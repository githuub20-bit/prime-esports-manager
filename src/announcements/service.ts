import { randomUUID } from "node:crypto";
import { and, desc, eq, inArray, sql, type SQL } from "drizzle-orm";
import {
  DiscordAPIError,
  PermissionFlagsBits as P,
  type Guild,
} from "discord.js";
import {
  announcementMessages as messages,
  announcementSettings as settings,
  announcementTemplates as templates,
} from "../db/announcements.js";
import { entranceMessages } from "../db/suite.js";
import { logDestinations, staffPolicies } from "../db/management.js";
import {
  authorizeStaff,
  destinationChannel,
  destinationChannelTypes,
  requireCondition,
  Rejection,
  selectedMember,
  selectedRole,
  selectedTextChannel,
  uuidPattern,
} from "../management/discord.js";
import {
  announcementCapabilities,
  type Capability,
} from "../management/policy.js";
import type { ManagementStore } from "../management/store.js";
import type { AuditWriter } from "../management/audit.js";
import {
  announcementPayload,
  publicationId,
  validateDraft,
  type AnnouncementDraft,
} from "./draft.js";

export type Publication = typeof messages.$inferSelect;
export const historyPageSize = 8;
export class AnnouncementChangedOutside extends Error {}

export function announcementStorageIssue(error: unknown) {
  for (let cause = error, depth = 0; depth < 5; depth++) {
    if (!cause || typeof cause !== "object") break;
    if ("code" in cause && cause.code === "42P01") return "migrationRequired";
    if ("code" in cause && cause.code === "42501") return "storagePermissions";
    cause = "cause" in cause ? cause.cause : undefined;
  }
}

export function createAnnouncements(
  store: ManagementStore,
  audit: AuditWriter,
) {
  const db = store.db;
  const authorize = async (
    guild: Guild,
    actorId: string,
    capability: Capability,
  ) =>
    authorizeStaff(
      guild,
      actorId,
      (await store.policies(guild.id)).staff,
      capability,
    );
  const channels = async (guildId: string) =>
    (await db.select().from(settings).where(eq(settings.guildId, guildId)))[0]
      ?.channels ?? [];
  const identity = (guildId: string, id: string) =>
    and(eq(messages.guildId, guildId), eq(messages.id, id));
  const report = (
    guild: Guild,
    actorId: string,
    action: string,
    outcome: string,
    row?: Partial<Publication>,
    state?: Record<string, string>,
  ) => {
    const event = {
      category: "announcement-logs",
      actorId,
      action: "announcement." + action,
      outcome,
      ...(row?.channelId ? { targetId: row.channelId } : {}),
      ...(row?.id ? { referenceId: row.id } : {}),
      state: {
        ...state,
        ...(row?.messageId ? { messageId: row.messageId } : {}),
      },
    };
    return outcome === "pending"
      ? store.audit({ ...event, guildId: guild.id, delivery: "skipped" })
      : audit(guild, event);
  };

  async function checkMessage(
    guild: Guild,
    channel: Awaited<ReturnType<typeof selectedTextChannel>>,
    row: Publication,
  ) {
    if (!row.messageId || row.status !== "published") return row;
    const bot = guild.members.me;
    if (
      !bot ||
      !channel.permissionsFor(bot).has([P.ViewChannel, P.ReadMessageHistory])
    )
      return row;
    try {
      await channel.messages.fetch({ message: row.messageId, force: true });
      return row;
    } catch (error) {
      if (!(error instanceof DiscordAPIError) || Number(error.code) !== 10008)
        return row;
      const [updated] = await db
        .update(messages)
        .set({ status: "missing" })
        .where(
          and(
            identity(guild.id, row.id),
            eq(messages.status, "published"),
            eq(messages.revision, row.revision),
          ),
        )
        .returning();
      return updated ?? row;
    }
  }

  async function available(guild: Guild, row: Publication) {
    requireCondition(row.messageId && row.status === "published", "missing");
    const [system] = await db
      .select({ id: entranceMessages.messageId })
      .from(entranceMessages)
      .where(
        and(
          eq(entranceMessages.guildId, guild.id),
          eq(entranceMessages.messageId, row.messageId),
        ),
      );
    requireCondition(!system, "denied");
  }

  return {
    channels,
    async logChannel(guildId: string) {
      const [row] = await db
        .select({ id: logDestinations.channelId })
        .from(logDestinations)
        .where(
          and(
            eq(logDestinations.guildId, guildId),
            eq(logDestinations.category, "announcement-logs"),
          ),
        );
      return row?.id;
    },
    async staffPermissions(guild: Guild, actorId: string, roleId: string) {
      await authorize(guild, actorId, "configure");
      await authorize(guild, actorId, "announcement.settings");
      return (await store.policies(guild.id)).staff.filter(
        (policy) => policy.roleId === roleId,
      );
    },
    async setStaffPermission(
      guild: Guild,
      actorId: string,
      roleId: string,
      capability: (typeof announcementCapabilities)[number],
      allowed: boolean,
    ) {
      await authorize(guild, actorId, "configure");
      await authorize(guild, actorId, "announcement.settings");
      requireCondition(
        announcementCapabilities.includes(capability),
        "invalid",
      );
      const role = await selectedRole(guild, roleId);
      requireCondition(role.id !== guild.id && !role.managed, "invalid");
      await store.initialize(guild.id);
      await db
        .insert(staffPolicies)
        .values({ guildId: guild.id, roleId, capability, allowed })
        .onConflictDoUpdate({
          target: [
            staffPolicies.guildId,
            staffPolicies.roleId,
            staffPolicies.capability,
          ],
          set: { allowed },
        });
      await report(guild, actorId, "permissions", "successful", undefined, {
        roleId,
        capability,
        allowed: String(allowed),
      });
    },
    async destinations(guild: Guild, actorId: string) {
      const configured = await channels(guild.id);
      if (!configured.length) return { configured, available: [] };
      const [actor, bot, guildChannels] = await Promise.all([
        selectedMember(guild, actorId),
        selectedMember(guild, guild.client.user.id),
        guild.channels.fetch(),
      ]);
      const available = configured.flatMap((id) => {
        const channel = guildChannels.get(id);
        return channel &&
          (channel.type === destinationChannelTypes[0] ||
            channel.type === destinationChannelTypes[1]) &&
          channel.permissionsFor(actor).has(P.ViewChannel) &&
          channel
            .permissionsFor(bot)
            .has([P.ViewChannel, P.SendMessages, P.EmbedLinks])
          ? [{ id, name: channel.name }]
          : [];
      });
      return { configured, available };
    },
    async selectDestination(guild: Guild, actorId: string, id: string) {
      requireCondition(
        (await channels(guild.id)).includes(id),
        "channelUnavailable",
      );
      await destinationChannel(guild, await selectedMember(guild, actorId), id);
    },
    async history(
      guild: Guild,
      actorId: string,
      filters: {
        channel?: string;
        actor?: string;
        status?: string;
        type?: AnnouncementDraft["type"];
      },
      page: number,
    ) {
      const actor = await authorize(guild, actorId, "announcement.history");
      const visible = (await guild.channels.fetch()).filter(
        (ch) => !!ch?.permissionsFor(actor).has(P.ViewChannel),
      );
      const where: SQL[] = [
        eq(messages.guildId, guild.id),
        inArray(messages.channelId, [...visible.keys()]),
      ];
      if (filters.channel) where.push(eq(messages.channelId, filters.channel));
      if (filters.actor) where.push(eq(messages.actorId, filters.actor));
      if (filters.status) where.push(eq(messages.status, filters.status));
      if (filters.type)
        where.push(sql`${messages.draft}->>'type' = ${filters.type}`);
      return db
        .select({
          id: messages.id,
          guildId: messages.guildId,
          channelId: messages.channelId,
          actorId: messages.actorId,
          messageId: messages.messageId,
          status: messages.status,
          createdAt: messages.createdAt,
          publishedAt: messages.publishedAt,
          editedAt: messages.editedAt,
          editorId: messages.editorId,
          deletedAt: messages.deletedAt,
          deleterId: messages.deleterId,
          draft: sql<
            Pick<AnnouncementDraft, "title" | "type" | "content">
          >`jsonb_build_object('type', ${messages.draft}->>'type', 'title', ${messages.draft}->>'title', 'content', left(${messages.draft}->>'content', 100))`,
        })
        .from(messages)
        .where(and(...where))
        .orderBy(desc(messages.createdAt), desc(messages.id))
        .limit(historyPageSize + 1)
        .offset(page * historyPageSize);
    },
    async historyDetail(
      guild: Guild,
      actorId: string,
      id: string,
      capability:
        | "announcement.history"
        | "announcement.edit"
        | "announcement.delete" = "announcement.history",
    ) {
      const actor = await authorize(guild, actorId, capability);
      requireCondition(uuidPattern.test(id), "invalid");
      const [row] = await db
        .select()
        .from(messages)
        .where(identity(guild.id, id));
      requireCondition(row, "missing");
      const channel = await selectedTextChannel(guild, actor, row.channelId);
      return checkMessage(guild, channel, row);
    },
    async lookup(
      guild: Guild,
      actorId: string,
      input: string,
      capability:
        "announcement.history" | "announcement.edit" | "announcement.delete",
    ) {
      const actor = await authorize(guild, actorId, capability);
      const parsed = publicationId(input, guild.id);
      requireCondition(parsed, "invalid");
      const [row] = await db
        .select()
        .from(messages)
        .where(
          and(
            eq(messages.guildId, guild.id),
            eq(messages.messageId, parsed.messageId),
          ),
        );
      requireCondition(
        row && (!parsed.channelId || parsed.channelId === row.channelId),
        "missing",
      );
      const channel = await selectedTextChannel(guild, actor, row.channelId);
      return checkMessage(guild, channel, row);
    },
    async execute(
      guild: Guild,
      actorId: string,
      request: {
        key: string;
        channelId: string;
        draft: AnnouncementDraft;
        allowMass: boolean;
        action: "send" | "edit" | "delete";
        existing?: Publication | undefined;
      },
    ) {
      const { action, key, channelId, draft, allowMass, existing } = request;
      const actor = await authorize(
        guild,
        actorId,
        action === "send"
          ? draft.type === "embed"
            ? "announcement.embed"
            : "announcement.publish"
          : action === "edit"
            ? "announcement.edit"
            : "announcement.delete",
      );
      requireCondition(
        (await channels(guild.id)).includes(channelId),
        "denied",
      );
      if (action !== "delete")
        requireCondition(validateDraft(draft), "invalid");
      const channel = await destinationChannel(
        guild,
        actor,
        channelId,
        action !== "send",
      );
      const payload = announcementPayload(draft, allowMass);
      if (action !== "delete" && payload.files?.length) {
        const bot = guild.members.me;
        requireCondition(
          bot && channel.permissionsFor(bot).has(P.AttachFiles),
          "channelBotPermissions",
        );
      }
      if (allowMass) {
        requireCondition(
          action !== "delete" && payload.allowedMentions.roles.length <= 100,
          "invalid",
        );
        await authorize(guild, actorId, "announcement.mentions");
        const bot = guild.members.me;
        requireCondition(
          bot &&
            channel.permissionsFor(actor).has(P.MentionEveryone) &&
            channel.permissionsFor(bot).has(P.MentionEveryone),
        );
      }
      if (action !== "send") {
        requireCondition(
          existing &&
            existing.guildId === guild.id &&
            existing.channelId === channelId,
          "invalid",
        );
        await available(guild, existing);
      }
      await store.initialize(guild.id);
      const [claimed] =
        action === "send"
          ? await db
              .insert(messages)
              .values({
                id: key,
                guildId: guild.id,
                channelId,
                actorId,
                draft,
                status: "pending",
                revision: key,
              })
              .onConflictDoNothing()
              .returning()
          : await db
              .update(messages)
              .set({
                status: action === "edit" ? "editing" : "deleting",
                revision: key,
              })
              .where(
                and(
                  identity(guild.id, existing!.id),
                  eq(messages.status, "published"),
                  eq(messages.revision, existing!.revision),
                ),
              )
              .returning();
      requireCondition(claimed, "conflict");
      await report(
        guild,
        actorId,
        action === "send" ? draft.type : action,
        "pending",
        claimed,
      );
      try {
        if (action === "send") {
          const message = await channel.send({
            ...payload,
            nonce: key.replaceAll("-", "").slice(0, 24),
            enforceNonce: true,
          });
          await db
            .update(messages)
            .set({
              messageId: message.id,
              status: "published",
              publishedAt: message.createdAt,
            })
            .where(identity(guild.id, claimed.id));
          await report(guild, actorId, draft.type, "successful", {
            ...claimed,
            messageId: message.id,
          });
        } else {
          const message = await channel.messages.fetch({
            message: existing!.messageId!,
            force: true,
          });
          requireCondition(
            message.author.id === guild.client.user.id && !message.webhookId,
            "denied",
          );
          if (
            (typeof message.content === "string" &&
              message.content !== existing!.draft.content) ||
            (message.editedTimestamp &&
              message.editedTimestamp > (existing!.editedAt?.getTime() ?? 0))
          )
            throw new AnnouncementChangedOutside();
          const updated =
            action === "edit"
              ? await message.edit({ ...payload, attachments: [] })
              : undefined;
          if (action === "delete") await message.delete();
          await db
            .update(messages)
            .set(
              action === "edit"
                ? {
                    draft,
                    status: "published",
                    editedAt: updated?.editedAt ?? new Date(),
                    editorId: actorId,
                  }
                : {
                    status: "deleted",
                    deletedAt: new Date(),
                    deleterId: actorId,
                  },
            )
            .where(identity(guild.id, claimed.id));
          await report(guild, actorId, action, "successful", claimed);
        }
      } catch (error) {
        const missing =
          error instanceof DiscordAPIError &&
          Number(error.code) === 10008 &&
          action !== "send";
        const rejected =
          error instanceof DiscordAPIError &&
          error.status >= 400 &&
          error.status < 500 &&
          error.status !== 429;
        const conflict =
          error instanceof Rejection ||
          error instanceof AnnouncementChangedOutside;
        const failure = conflict
          ? "published"
          : missing
            ? "missing"
            : rejected
              ? action === "send"
                ? "failed"
                : "published"
              : "uncertain";
        await db
          .update(messages)
          .set({ status: failure })
          .where(
            and(
              identity(guild.id, claimed.id),
              inArray(messages.status, ["pending", "editing", "deleting"]),
            ),
          );
        await report(
          guild,
          actorId,
          action,
          conflict || missing || rejected ? "failed" : "uncertain",
          claimed,
        );
        throw error;
      }
    },
    async setChannels(guild: Guild, actorId: string, values: string[]) {
      const actor = await authorize(guild, actorId, "announcement.settings");
      requireCondition(
        values.length <= 25 && new Set(values).size === values.length,
        "invalid",
      );
      for (const id of values) await destinationChannel(guild, actor, id);
      await store.initialize(guild.id);
      await db
        .insert(settings)
        .values({ guildId: guild.id, channels: values })
        .onConflictDoUpdate({
          target: settings.guildId,
          set: { channels: values },
        });
      await report(guild, actorId, "settings", "successful", undefined, {
        channels: values.join(","),
      });
    },
    async setLog(guild: Guild, actorId: string, id: string) {
      const actor = await authorize(guild, actorId, "announcement.settings");
      await destinationChannel(guild, actor, id);
      await store.initialize(guild.id);
      await db
        .insert(logDestinations)
        .values({
          guildId: guild.id,
          category: "announcement-logs",
          channelId: id,
        })
        .onConflictDoUpdate({
          target: [logDestinations.guildId, logDestinations.category],
          set: { channelId: id },
        });
      await report(guild, actorId, "settings", "successful", { channelId: id });
    },
    async templates(guildId: string, page = 0) {
      return db
        .select({ id: templates.id, name: templates.name })
        .from(templates)
        .where(eq(templates.guildId, guildId))
        .orderBy(templates.name, templates.id)
        .limit(14)
        .offset(page * 14);
    },
    async template(guild: Guild, actorId: string, id: string) {
      await authorize(guild, actorId, "announcement.templates");
      requireCondition(uuidPattern.test(id), "invalid");
      const [row] = await db
        .select()
        .from(templates)
        .where(and(eq(templates.guildId, guild.id), eq(templates.id, id)));
      return row;
    },
    async saveTemplate(
      guild: Guild,
      actorId: string,
      draft: AnnouncementDraft,
      name: string,
      id?: string,
    ) {
      await authorize(guild, actorId, "announcement.templates");
      requireCondition(
        name.length > 0 && name.length <= 80 && validateDraft(draft),
        "invalid",
      );
      await store.initialize(guild.id);
      const [row] = id
        ? await db
            .update(templates)
            .set({ name, draft, updatedAt: new Date() })
            .where(and(eq(templates.guildId, guild.id), eq(templates.id, id)))
            .returning()
        : await db
            .insert(templates)
            .values({ id: randomUUID(), guildId: guild.id, name, draft })
            .returning();
      requireCondition(row, "missing");
      await report(
        guild,
        actorId,
        id ? "templateEdit" : "templateCreate",
        "successful",
        undefined,
        { templateId: row.id },
      );
      return row;
    },
    async deleteTemplate(guild: Guild, actorId: string, id: string) {
      await authorize(guild, actorId, "announcement.templates");
      const [row] = await db
        .delete(templates)
        .where(and(eq(templates.guildId, guild.id), eq(templates.id, id)))
        .returning();
      requireCondition(row, "missing");
      await report(guild, actorId, "templateDelete", "successful", undefined, {
        templateId: id,
      });
    },
  };
}
