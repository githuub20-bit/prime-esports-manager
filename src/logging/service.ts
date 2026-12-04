import { renderLog } from "./render.js";
import { and, asc, eq, lte, sql } from "drizzle-orm";
import {
  DiscordAPIError,
  PermissionFlagsBits as P,
  type Guild,
  type GuildMember,
} from "discord.js";
import type { Logger } from "pino";
import { gatewayLogs, loggingPolicies } from "../db/suite.js";
import { logDestinations } from "../db/management.js";
import type { ManagementStore } from "../management/store.js";
import { destinationChannel, textChannel } from "../management/discord.js";
import { errorDetails } from "../logger.js";
import { eventTitle } from "./labels.js";
import { type LogCategory, type LogEvent } from "./events.js";
import type { Language } from "../localization.js";

export function actionLabel(language: Language, action: string) {
  return eventTitle(language, action);
}

export function createLogging(store: ManagementStore, logger: Logger) {
  const db = store.db;
  async function policy(guildId: string, category: string) {
    const [row] = await db
      .select()
      .from(loggingPolicies)
      .where(
        and(
          eq(loggingPolicies.guildId, guildId),
          eq(loggingPolicies.category, category),
        ),
      );
    return row;
  }
  return {
    policy,
    async list(guildId: string) {
      const [policies, destinations] = await Promise.all([
        db
          .select()
          .from(loggingPolicies)
          .where(eq(loggingPolicies.guildId, guildId)),
        db
          .select()
          .from(logDestinations)
          .where(eq(logDestinations.guildId, guildId)),
      ]);
      return { policies, destinations };
    },
    async setChannel(
      guild: Guild,
      actor: GuildMember,
      category: LogCategory,
      channelId: string,
    ) {
      const channel = await destinationChannel(guild, actor, channelId);
      await store.initialize(guild.id);
      await db
        .insert(logDestinations)
        .values({ guildId: guild.id, category, channelId })
        .onConflictDoUpdate({
          target: [logDestinations.guildId, logDestinations.category],
          set: { channelId },
        });
      return channel;
    },
    async configure(
      guildId: string,
      category: LogCategory,
      changes: {
        enabled?: boolean;
        retentionDays?: number;
        language?: Language;
      },
    ) {
      await store.initialize(guildId);
      await db
        .insert(loggingPolicies)
        .values({ guildId, category, enabled: false, ...changes })
        .onConflictDoUpdate({
          target: [loggingPolicies.guildId, loggingPolicies.category],
          set: changes,
        });
    },
    async enqueue(guildId: string, event: LogEvent) {
      const settings = await policy(guildId, event.category);
      if (!settings?.enabled) return false;
      const [row] = await db
        .insert(gatewayLogs)
        .values({
          guildId,
          ...event,
          retainUntil: new Date(Date.now() + settings.retentionDays * 86400000),
        })
        .onConflictDoNothing()
        .returning({ id: gatewayLogs.id });
      return !!row;
    },
    async drain(guild: Guild) {
      const now = new Date();
      await db
        .delete(gatewayLogs)
        .where(
          and(
            eq(gatewayLogs.guildId, guild.id),
            lte(gatewayLogs.retainUntil, now),
          ),
        );
      await db
        .update(gatewayLogs)
        .set({ delivery: "uncertain" })
        .where(
          and(
            eq(gatewayLogs.guildId, guild.id),
            eq(gatewayLogs.delivery, "sending"),
            lte(gatewayLogs.nextAttempt, now),
          ),
        );
      const queued = await db
        .select()
        .from(gatewayLogs)
        .where(
          and(
            eq(gatewayLogs.guildId, guild.id),
            eq(gatewayLogs.delivery, "queued"),
            lte(gatewayLogs.nextAttempt, now),
          ),
        )
        .orderBy(asc(gatewayLogs.nextAttempt))
        .limit(10);
      for (const event of queued) {
        const identity = and(
          eq(gatewayLogs.guildId, guild.id),
          eq(gatewayLogs.id, event.id),
        );
        const [claim] = await db
          .update(gatewayLogs)
          .set({
            delivery: "sending",
            attempts: sql`${gatewayLogs.attempts}+1`,
            nextAttempt: new Date(Date.now() + 5 * 60_000),
          })
          .where(
            and(
              identity,
              eq(gatewayLogs.delivery, "queued"),
              eq(gatewayLogs.attempts, event.attempts),
            ),
          )
          .returning();
        if (!claim) continue;
        let delivery = "sent";
        let delay = 0;
        try {
          const settings = await policy(guild.id, event.category);
          const destination =
            settings?.enabled &&
            (await store.destination(guild.id, event.category));
          const bot = guild.members.me;
          if (!destination || !bot)
            delivery = destination ? "failed" : "skipped";
          else {
            const channel = await textChannel(guild, destination);
            if (
              !channel.isSendable() ||
              !channel
                .permissionsFor(bot)
                .has([P.ViewChannel, P.SendMessages, P.EmbedLinks])
            )
              delivery = "failed";
            else {
              const language = settings?.language ?? "en";
              const embed = await renderLog(guild, language, event);
              await channel.send({
                embeds: [embed],
                allowedMentions: { parse: [] },
                nonce: event.id.replaceAll("-", "").slice(0, 24),
                enforceNonce: true,
              });
            }
          }
        } catch (error) {
          const retry =
            error instanceof DiscordAPIError &&
            (error.status === 429 || error.status >= 500) &&
            claim.attempts < 4;
          delivery = retry
            ? "queued"
            : error instanceof DiscordAPIError && error.status < 500
              ? "failed"
              : "uncertain";
          delay = retry ? 10000 * 2 ** (claim.attempts - 1) : 0;
          logger.warn(
            { ...errorDetails(error), eventId: event.id, delivery },
            "Gateway log delivery failed",
          );
        }
        await db
          .update(gatewayLogs)
          .set({ delivery, nextAttempt: new Date(Date.now() + delay) })
          .where(and(identity, eq(gatewayLogs.delivery, "sending")));
      }
    },
  };
}
export type Logging = ReturnType<typeof createLogging>;
