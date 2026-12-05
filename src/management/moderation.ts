import { and, desc, eq, lte } from "drizzle-orm";
import {
  ChannelType,
  PermissionFlagsBits as P,
  type Guild,
  type GuildMember,
  type GuildTextBasedChannel,
} from "discord.js";
import type { AuditWriter } from "./audit.js";
import { operations } from "../db/management.js";
import { member, requireCondition, textChannel } from "./discord.js";
import { nativePermissions, targetAllowed, type Capability } from "./policy.js";
import type { ManagementStore, Operation } from "./store.js";

export type ModerationAction = keyof typeof nativePermissions;
export const moderationActions = Object.keys(
  nativePermissions,
) as ModerationAction[];
export const channelActions = ["purge", "slowmode", "lock", "unlock"];
export const confirmations = new Set<string>([
  "timeout",
  "untimeout",
  "kick",
  "ban",
  "unban",
  "purge",
  "lock",
  "unlock",
]);
export function moderationCapability(action: string): Capability {
  return channelActions.includes(action)
    ? "moderation.channel"
    : "moderation.member";
}
export function sendMessagesState(
  overwrite:
    | {
        allow: { has(flag: bigint): boolean };
        deny: { has(flag: bigint): boolean };
      }
    | undefined,
) {
  if (overwrite?.deny.has(P.SendMessages)) return false;
  return overwrite?.allow.has(P.SendMessages) ? true : null;
}

function overwriteChannel(channel: GuildTextBasedChannel) {
  requireCondition(
    channel.type === ChannelType.GuildText ||
      channel.type === ChannelType.GuildAnnouncement,
    "invalid",
  );
  return channel;
}

export function createModeration(store: ManagementStore, audit?: AuditWriter) {
  async function priorLock(guildId: string, channelId: string) {
    const [row] = await store.db
      .select()
      .from(operations)
      .where(
        and(
          eq(operations.guildId, guildId),
          eq(operations.targetId, channelId),
          eq(operations.kind, "lock"),
          eq(operations.status, "successful"),
        ),
      )
      .orderBy(desc(operations.createdAt))
      .limit(1);
    return row;
  }
  async function revokePrevious(
    guildId: string,
    row: Operation,
    action: string,
  ) {
    const [prior] = await store.db
      .select()
      .from(operations)
      .where(
        and(
          eq(operations.guildId, guildId),
          eq(operations.targetId, row.targetId),
          eq(operations.kind, action),
          eq(operations.status, "successful"),
        ),
      )
      .orderBy(desc(operations.createdAt))
      .limit(1);
    if (prior)
      await store.updateOperation(guildId, prior.id, "successful", {
        status: "revoked",
        result: row.id,
      });
    return prior?.id;
  }

  return {
    async automatic(
      guild: Guild,
      target: GuildMember,
      input: {
        kind: "warn" | "timeout";
        incidentId: string;
        reason: string;
        channelId: string;
        seconds: number;
        stillEnabled(): void;
      },
    ) {
      const bot = guild.members.me;
      requireCondition(
        bot &&
          guild.id === target.guild.id &&
          target.id !== guild.ownerId &&
          !target.user.bot &&
          !target.permissions.has(P.Administrator) &&
          bot.roles.highest.comparePositionTo(target.roles.highest) > 0,
      );
      requireCondition(
        Number.isInteger(input.seconds) &&
          input.seconds >= 1 &&
          input.seconds <= 2_419_200,
      );
      const timeout = input.kind === "timeout";
      const expiresAt = timeout
        ? new Date(Date.now() + input.seconds * 1000)
        : null;
      if (
        expiresAt &&
        (target.communicationDisabledUntilTimestamp ?? 0) >= expiresAt.getTime()
      )
        return;
      if (timeout) requireCondition(target.moderatable);
      input.stillEnabled();
      const row = await store.createOperation(
        {
          guildId: guild.id,
          actorId: bot.id,
          targetId: target.id,
          kind: input.kind,
          interactionId: "automod:" + input.incidentId,
          reason: input.reason,
          subject: "member:" + target.id,
          status: "running",
          data: {
            channelId: input.channelId,
            ...(timeout ? { duration: input.seconds } : {}),
          },
        },
        true,
      );
      requireCondition(row, "conflict");
      try {
        if (expiresAt) {
          const fresh = await member(guild, target.id);
          requireCondition(fresh?.moderatable);
          if (
            (fresh.communicationDisabledUntilTimestamp ?? 0) >=
            expiresAt.getTime()
          ) {
            await store.updateOperation(guild.id, row.id, "running", {
              status: "failed",
              result: "longer-timeout-preserved",
            });
            return;
          }
          input.stillEnabled();
          await fresh.disableCommunicationUntil(expiresAt, input.reason);
        }
        if (!expiresAt) input.stillEnabled();
        const completed = await store.updateOperation(
          guild.id,
          row.id,
          "running",
          {
            status: "successful",
            result: timeout ? "timeout-set" : "warning-recorded",
            expiresAt,
          },
        );
        requireCondition(completed, "conflict");
        return completed;
      } catch (error) {
        await store.updateOperation(guild.id, row.id, "running", {
          status: "uncertain",
          result: "automatic-execution-unconfirmed",
        });
        throw error;
      }
    },
    async execute(
      guild: Guild,
      actor: GuildMember,
      operation: Operation,
      protectedIds: ReadonlySet<string>,
    ) {
      const action = operation.kind as ModerationAction;
      const reason = operation.reason;
      const bot = await member(guild, guild.client.user.id);
      requireCondition(bot);
      const permission = nativePermissions[action];
      if (channelActions.includes(action)) {
        const channel = await textChannel(guild, operation.targetId);
        const botPermissions = channel.permissionsFor(bot);
        requireCondition(
          channel.permissionsFor(actor).has([P.ViewChannel, permission]) &&
            botPermissions.has([P.ViewChannel, permission]),
        );
        if (action === "purge") {
          requireCondition(
            channel.isTextBased() &&
              "bulkDelete" in channel &&
              botPermissions.has([P.ViewChannel, P.ReadMessageHistory]),
            "invalid",
          );
          const messages = await channel.bulkDelete(
            operation.data.amount ?? 0,
            true,
          );
          return {
            result: "deleted:" + messages.size,
            data: { ...operation.data, amount: messages.size },
          };
        }
        const editable = overwriteChannel(channel);
        if (action === "slowmode") {
          await editable.setRateLimitPerUser(
            operation.data.duration ?? 0,
            reason,
          );
          return { result: "slowmode-updated", data: operation.data };
        }
        const overwrite = editable.permissionOverwrites.cache.get(guild.id);
        const original = sendMessagesState(overwrite);
        const previous = await priorLock(guild.id, channel.id);
        if (action === "lock") {
          requireCondition(!previous && original !== false, "conflict");
          const data = {
            ...operation.data,
            previousSendMessages: original,
            hadOverwrite: !!overwrite,
          };
          requireCondition(
            await store.updateOperation(guild.id, operation.id, "running", {
              data,
            }),
            "conflict",
          );
          await editable.permissionOverwrites.edit(
            guild.roles.everyone,
            { SendMessages: false },
            { reason },
          );
          return { result: "everyone-send-messages-denied", data };
        }
        requireCondition(
          previous && original === false && overwrite,
          "conflict",
        );
        const onlyRecordedDeny =
          overwrite.allow.bitfield === 0n &&
          overwrite.deny.bitfield === P.SendMessages;
        if (!previous.data.hadOverwrite && onlyRecordedDeny)
          await editable.permissionOverwrites.delete(
            guild.roles.everyone,
            reason,
          );
        else
          await editable.permissionOverwrites.edit(
            guild.roles.everyone,
            { SendMessages: previous.data.previousSendMessages ?? null },
            { reason },
          );
        await store.updateOperation(guild.id, previous.id, "successful", {
          status: "revoked",
          result: operation.id,
        });
        return {
          result: "overwrite-restored",
          data: { ...operation.data, relatedId: previous.id },
        };
      }

      requireCondition(
        actor.permissions.has(permission) &&
          (action === "warn" || bot.permissions.has(permission)),
      );
      if (action === "unban") {
        requireCondition(
          operation.targetId !== actor.id &&
            operation.targetId !== bot.id &&
            operation.targetId !== guild.ownerId,
        );
        await guild.bans.remove(operation.targetId, reason);
        const relatedId = await revokePrevious(guild.id, operation, "ban");
        return {
          result: "unbanned",
          data: { ...operation.data, ...(relatedId ? { relatedId } : {}) },
        };
      }

      await guild.roles.fetch();
      const target = await member(guild, operation.targetId);
      requireCondition(
        target && targetAllowed(actor, bot, target, protectedIds),
      );
      if (action === "warn")
        return { result: "warning-recorded", data: operation.data };
      if (action === "timeout" || action === "untimeout") {
        requireCondition(!target.user.bot && target.moderatable);
        if (action === "timeout") {
          const expiresAt = new Date(
            Date.now() + (operation.data.duration ?? 0) * 1000,
          );
          await target.disableCommunicationUntil(expiresAt, reason);
          const relatedId = await revokePrevious(
            guild.id,
            operation,
            "timeout",
          );
          return {
            result: "timeout-set",
            data: { ...operation.data, ...(relatedId ? { relatedId } : {}) },
            expiresAt,
          };
        }
        await target.timeout(null, reason);
        const relatedId = await revokePrevious(guild.id, operation, "timeout");
        return {
          result: "timeout-cleared",
          data: { ...operation.data, ...(relatedId ? { relatedId } : {}) },
        };
      }
      if (action === "kick") {
        requireCondition(target.kickable);
        await target.kick(reason);
      } else {
        requireCondition(action === "ban" && target.bannable);
        await target.ban({ reason });
      }
      return {
        result: action === "kick" ? "kicked" : "banned",
        data: operation.data,
      };
    },
    async reconcile(guild: Guild) {
      const due = await store.db
        .select()
        .from(operations)
        .where(
          and(
            eq(operations.guildId, guild.id),
            eq(operations.kind, "timeout"),
            eq(operations.status, "successful"),
            lte(operations.expiresAt, new Date()),
          ),
        )
        .orderBy(operations.expiresAt)
        .limit(20);
      for (const entry of due) {
        const target = await member(guild, entry.targetId);
        const actual = target?.communicationDisabledUntilTimestamp ?? 0;
        const updated = await store.updateOperation(
          guild.id,
          entry.id,
          "successful",
          {
            status: actual > Date.now() ? "revoked" : "expired",
            result:
              actual > Date.now() ? "replaced-in-discord" : "timeout-ended",
          },
        );
        if (updated && audit)
          await audit(guild, {
            actorId: guild.client.user.id,
            targetId: entry.targetId,
            category: "moderation-logs",
            action: "caseUpdate",
            outcome: updated.status,
            referenceId: entry.id,
            state: {
              caseNumber: String(entry.caseNumber),
              previousStatus: entry.status,
              newStatus: updated.status,
            },
          });
      }
    },
  };
}
