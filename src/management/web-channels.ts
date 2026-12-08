import {
  ChannelType,
  PermissionFlagsBits as P,
  type Guild,
  type GuildChannel,
} from "discord.js";
import { createHash } from "node:crypto";
import { z } from "zod";
import {
  authorizeStaff,
  member,
  requireCondition,
  safeUserText,
  selectedRole,
  snowflakePattern,
} from "./discord.js";
import type { ManagementStore } from "./store.js";

const channelId = z.string().regex(snowflakePattern);
const title = z.string().trim().min(1).max(100).refine(safeUserText);
const topic = z.string().trim().max(1024).refine(safeUserText);
const interval = z.number().int().min(0).max(21600);
const base = {
  id: z.uuid(),
  revision: z
    .string()
    .regex(/^[0-9a-f]{64}$/)
    .optional(),
  confirmed: z.literal(true),
  reason: z.string().trim().min(5).max(400).refine(safeUserText),
};
export const channelMutation = z.discriminatedUnion("action", [
  z.strictObject({
    ...base,
    action: z.literal("create"),
    name: title,
    type: z.enum(["text", "voice", "category", "forum", "announcement"]),
    parent: channelId.optional(),
  }),
  z.strictObject({
    ...base,
    action: z.literal("edit"),
    target: channelId,
    name: title,
    topic: topic.optional(),
    interval: interval.optional(),
    nsfw: z.boolean().optional(),
    bitrate: z.number().int().min(8000).max(384000).optional(),
    userLimit: z.number().int().min(0).max(99).optional(),
  }),
  z.strictObject({
    ...base,
    action: z.literal("position"),
    target: channelId,
    position: z.number().int().min(0).max(499),
  }),
  z.strictObject({ ...base, action: z.literal("delete"), target: channelId }),
  z.strictObject({ ...base, action: z.literal("clone"), target: channelId }),
  z.strictObject({ ...base, action: z.literal("sync"), target: channelId }),
  z.strictObject({
    ...base,
    action: z.literal("move"),
    target: channelId,
    parent: channelId.nullable(),
  }),
  z.strictObject({
    ...base,
    action: z.literal("overwrite"),
    target: channelId,
    role: channelId,
    subjectType: z.enum(["role", "member"]).default("role"),
    permission: z.enum(["ViewChannel", "SendMessages", "Connect", "Speak"]),
    decision: z.enum(["allow", "deny", "inherit"]),
  }),
]);
const supported = [
  ChannelType.GuildText,
  ChannelType.GuildVoice,
  ChannelType.GuildCategory,
  ChannelType.GuildAnnouncement,
  ChannelType.GuildForum,
];
const types = {
  text: ChannelType.GuildText,
  voice: ChannelType.GuildVoice,
  category: ChannelType.GuildCategory,
  forum: ChannelType.GuildForum,
  announcement: ChannelType.GuildAnnouncement,
} as const;

function revisionOf(channel: GuildChannel) {
  return createHash("sha256")
    .update(
      JSON.stringify([
        channel.name,
        channel.parentId,
        channel.rawPosition,
        "topic" in channel ? channel.topic : null,
        "rateLimitPerUser" in channel ? channel.rateLimitPerUser : null,
        "nsfw" in channel ? channel.nsfw : null,
        "bitrate" in channel ? channel.bitrate : null,
        "userLimit" in channel ? channel.userLimit : null,
        channel.permissionOverwrites.cache
          .map(
            (entry) =>
              [
                entry.id,
                String(entry.allow.bitfield),
                String(entry.deny.bitfield),
              ] as const,
          )
          .sort((a, b) => a[0].localeCompare(b[0])),
      ]),
    )
    .digest("hex");
}

export function createWebChannels(store: ManagementStore) {
  async function context(guild: Guild, id: string, write = false) {
    const { staff } = await store.policies(guild.id);
    const actor = await authorizeStaff(
      guild,
      id,
      staff,
      write ? "channels.manage" : "channels.read",
    );
    const bot = await member(guild, guild.client.user.id);
    requireCondition(bot);
    return { actor, bot };
  }
  async function scoped(guild: Guild, id: string, write = false) {
    const target = await guild.channels.fetch(id, { force: true });
    requireCondition(
      target &&
        !target.isThread() &&
        (!write || supported.includes(target.type)),
      "missing",
    );
    return target;
  }
  return {
    async detail(
      guild: Guild,
      actorId: string,
      id: string,
      subject?: { id: string; kind: "role" | "member" },
    ) {
      const { actor } = await context(guild, actorId);
      const channel = await scoped(guild, id);
      const permissions = channel.permissionsFor(actor);
      requireCondition(permissions.has(P.ViewChannel));
      const resolved = subject
        ? subject.kind === "role"
          ? await selectedRole(guild, subject.id)
          : await member(guild, subject.id)
        : undefined;
      if (subject) requireCondition(resolved, "missing");
      return {
        id: channel.id,
        revision: revisionOf(channel),
        name: channel.name,
        parent: channel.parentId,
        type: ChannelType[channel.type],
        canEdit:
          supported.includes(channel.type) && permissions.has(P.ManageChannels),
        canPosition: actor.id === guild.ownerId,
        position: channel.rawPosition,
        topic: "topic" in channel ? channel.topic : null,
        interval:
          "rateLimitPerUser" in channel ? channel.rateLimitPerUser : null,
        nsfw:
          "nsfw" in channel && typeof channel.nsfw === "boolean"
            ? channel.nsfw
            : null,
        bitrate: "bitrate" in channel ? channel.bitrate : null,
        maximumBitrate: guild.maximumBitrate,
        userLimit: "userLimit" in channel ? channel.userLimit : null,
        permissions: permissions.toArray(),
        ...(resolved
          ? { effective: channel.permissionsFor(resolved).toArray() }
          : {}),
        overwrites: permissions.has(P.ManageRoles)
          ? channel.permissionOverwrites.cache.map((entry) => ({
              id: entry.id,
              allow: entry.allow.toArray(),
              deny: entry.deny.toArray(),
            }))
          : null,
      };
    },
    async mutate(
      guild: Guild,
      actorId: string,
      input: z.infer<typeof channelMutation>,
    ) {
      const { actor, bot } = await context(guild, actorId, true);
      requireCondition(
        actor.permissions.has(P.ManageChannels) &&
          bot.permissions.has(P.ManageChannels),
      );
      const channel =
        input.action === "create"
          ? null
          : await scoped(guild, input.target, true);
      if (channel) {
        requireCondition(
          channel
            .permissionsFor(actor)
            .has([P.ViewChannel, P.ManageChannels]) &&
            channel.permissionsFor(bot).has([P.ViewChannel, P.ManageChannels]),
        );
        requireCondition(
          !input.revision || input.revision === revisionOf(channel),
          "conflict",
        );
      }
      if (
        (input.action === "create" || input.action === "move") &&
        input.parent
      ) {
        const parent = await scoped(guild, input.parent);
        requireCondition(
          (input.action !== "create" || input.type !== "category") &&
            parent.type === ChannelType.GuildCategory &&
            parent
              .permissionsFor(actor)
              .has([P.ViewChannel, P.ManageChannels]) &&
            parent.permissionsFor(bot).has([P.ViewChannel, P.ManageChannels]),
        );
      }
      if (
        input.action === "move" ||
        input.action === "clone" ||
        input.action === "sync"
      ) {
        requireCondition(
          actor.id === guild.ownerId &&
            channel &&
            channel.type !== ChannelType.GuildCategory,
        );
        if (input.action === "clone")
          requireCondition(channel.permissionsFor(bot).has(P.ManageRoles));
        if (input.action === "sync") {
          const parent = channel.parent;
          requireCondition(
            parent &&
              bot.permissions.has(P.Administrator) &&
              parent.permissionsFor(bot).has(P.ManageRoles),
          );
        }
      }
      if (
        input.action === "delete" &&
        channel?.type === ChannelType.GuildCategory
      ) {
        const channels = await guild.channels.fetch();
        requireCondition(
          !channels.some((entry) => entry?.parentId === channel.id),
          "conflict",
        );
      }
      if (input.action === "edit") {
        if (input.topic !== undefined || input.nsfw !== undefined)
          requireCondition(
            channel &&
              [
                ChannelType.GuildText,
                ChannelType.GuildForum,
                ChannelType.GuildAnnouncement,
              ].includes(channel.type),
            "invalid",
          );
        if (input.interval !== undefined)
          requireCondition(channel?.type === ChannelType.GuildText, "invalid");
        if (input.bitrate !== undefined || input.userLimit !== undefined)
          requireCondition(
            channel?.type === ChannelType.GuildVoice &&
              (input.bitrate === undefined ||
                input.bitrate <= guild.maximumBitrate),
            "invalid",
          );
      }
      if (input.action === "position") {
        // Ordering can shift invisible or protected siblings, so require the guild owner.
        requireCondition(actor.id === guild.ownerId);
      }
      if (input.action === "overwrite") {
        requireCondition(channel);
        const flag = P[input.permission];
        requireCondition(
          channel.permissionsFor(actor).has([P.ManageRoles, flag]) &&
            channel.permissionsFor(bot).has([P.ManageRoles, flag]) &&
            (input.permission === "ViewChannel"
              ? actor.id === guild.ownerId &&
                bot.permissions.has(P.Administrator)
              : channel.type === ChannelType.GuildText
                ? input.permission === "SendMessages"
                : channel.type === ChannelType.GuildVoice &&
                  input.permission !== "SendMessages"),
        );
        if (input.subjectType === "member") {
          const target = await member(guild, input.role);
          requireCondition(
            target &&
              !target.user.bot &&
              target.id !== actor.id &&
              target.id !== guild.ownerId &&
              !target.permissions.has(P.Administrator) &&
              bot.roles.highest.comparePositionTo(target.roles.highest) > 0 &&
              (actor.id === guild.ownerId ||
                actor.roles.highest.comparePositionTo(target.roles.highest) >
                  0),
          );
        } else {
          const role = await selectedRole(guild, input.role);
          requireCondition(
            role.id === guild.id
              ? input.permission === "ViewChannel"
              : !role.managed &&
                  !role.permissions.has(P.Administrator) &&
                  bot.roles.highest.comparePositionTo(role) > 0 &&
                  (actor.id === guild.ownerId ||
                    actor.roles.highest.comparePositionTo(role) > 0),
          );
        }
      }
      const kind = "channel." + input.action;
      const correlationId = "web:" + actorId + ":" + input.id;
      const operation = await store.createOperation({
        interactionId: correlationId,
        guildId: guild.id,
        actorId,
        targetId: channel?.id ?? guild.id,
        kind,
        reason: input.reason,
        status: "running",
        subject: channel ? "channel:" + channel.id : null,
      });
      requireCondition(operation, "conflict");
      const event = {
        guildId: guild.id,
        actorId,
        action: kind,
        category: "channel-logs",
        reason: input.reason,
        referenceId: operation.id,
        correlationId,
      };
      let result = operation.targetId;
      try {
        await store.audit({
          ...event,
          targetId: result,
          outcome: "pending",
          delivery: "disabled",
        });
        if (input.action === "create") {
          const created = await guild.channels.create({
            name: input.name,
            type: types[input.type],
            reason: input.reason,
            ...(input.parent ? { parent: input.parent } : {}),
          });
          result = created.id;
        } else {
          requireCondition(channel, "missing");
          if (input.action === "edit")
            await channel.edit({
              name: input.name,
              reason: input.reason,
              ...(input.topic !== undefined
                ? { topic: input.topic || null }
                : {}),
              ...(input.interval !== undefined
                ? { rateLimitPerUser: input.interval }
                : {}),
              ...(input.nsfw !== undefined ? { nsfw: input.nsfw } : {}),
              ...(input.bitrate !== undefined
                ? { bitrate: input.bitrate }
                : {}),
              ...(input.userLimit !== undefined
                ? { userLimit: input.userLimit }
                : {}),
            });
          else if (input.action === "delete")
            await channel.delete(input.reason);
          else if (input.action === "position")
            await channel.setPosition(input.position, { reason: input.reason });
          else if (input.action === "move")
            await channel.setParent(input.parent, {
              lockPermissions: false,
              reason: input.reason,
            });
          else if (input.action === "clone")
            result = (await channel.clone({ reason: input.reason })).id;
          else if (input.action === "sync") await channel.lockPermissions();
          else
            await channel.permissionOverwrites.edit(
              input.role,
              {
                [input.permission]:
                  input.decision === "inherit"
                    ? null
                    : input.decision === "allow",
              },
              {
                reason: input.reason,
                type: input.subjectType === "member" ? 1 : 0,
              },
            );
        }
      } catch (error) {
        await store.completeOperation(
          guild.id,
          operation.id,
          { status: "uncertain" },
          { ...event, targetId: result, outcome: "uncertain" },
        );
        throw error;
      }
      await store.completeOperation(
        guild.id,
        operation.id,
        { status: "successful", result },
        {
          ...event,
          targetId: result,
          outcome: "successful",
        },
      );
      return { id: result };
    },
  };
}
