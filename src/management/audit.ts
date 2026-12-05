import { renderLog } from "../logging/render.js";
import { and, asc, eq, inArray, lte, sql } from "drizzle-orm";
import { auditEvents } from "../db/management.js";
import { loggingPolicies } from "../db/suite.js";
import { logCategories } from "../logging/events.js";
import {
  DiscordAPIError,
  PermissionFlagsBits as P,
  type Guild,
} from "discord.js";
import type { Logger } from "pino";
import { errorDetails } from "../logger.js";
import type { Language } from "../localization.js";
import type { Audit, AuditRow, ManagementStore } from "./store.js";
import { privateModerationDestination } from "./discord.js";

export const categories = logCategories;

export function createAudit(store: ManagementStore, logger: Logger) {
  async function deliver(guild: Guild, row: AuditRow, language: Language) {
    const event = row;
    const identity = and(
      eq(auditEvents.guildId, guild.id),
      eq(auditEvents.id, row.id),
    );
    const [claim] = await store.db
      .update(auditEvents)
      .set({
        delivery: "sending",
        deliveryAttempts: sql`${auditEvents.deliveryAttempts}+1`,
        nextDeliveryAt: new Date(Date.now() + 5 * 60_000),
      })
      .where(
        and(
          identity,
          inArray(auditEvents.delivery, ["pending", "retry"]),
          lte(auditEvents.nextDeliveryAt, new Date()),
        ),
      )
      .returning({ attempts: auditEvents.deliveryAttempts });
    if (!claim) return row;
    const state = async (delivery: string, delay = 0) => {
      try {
        await store.db
          .update(auditEvents)
          .set({ delivery, nextDeliveryAt: new Date(Date.now() + delay) })
          .where(and(identity, eq(auditEvents.delivery, "sending")));
      } catch (error) {
        logger.error(
          { ...errorDetails(error), eventId: row.id },
          "Audit delivery state update failed",
        );
      }
    };
    try {
      const [policy] = await store.db
        .select()
        .from(loggingPolicies)
        .where(
          and(
            eq(loggingPolicies.guildId, guild.id),
            eq(loggingPolicies.category, event.category),
          ),
        );
      if (policy?.enabled === false && event.action !== "configuration.test") {
        await state("disabled");
        return row;
      }
      language = policy?.language ?? language;
      const automatic = event.category.startsWith("automod-");
      const registration = event.category === "registration-logs";
      const destination =
        (await store.destination(guild.id, event.category)) ||
        (automatic
          ? await store.destination(guild.id, "automod-logs")
          : undefined);
      if (!destination) {
        await state("unconfigured");
        return row;
      }
      const channel =
        automatic || registration
          ? await guild.channels.fetch(destination, { force: true })
          : await guild.channels.fetch(destination);
      const bot = guild.members.me;
      if (
        !channel?.isTextBased() ||
        !channel.isSendable() ||
        ((automatic || registration) &&
          !privateModerationDestination(
            channel,
            (await store.policies(guild.id)).staff,
            registration ? "verification.logs" : "automod.history",
          )) ||
        !bot ||
        !channel
          .permissionsFor(bot)
          .has([P.ViewChannel, P.SendMessages, P.EmbedLinks])
      ) {
        await state("failed");
        return row;
      }
      const embed = await renderLog(guild, language, event);
      await channel.send({
        embeds: [embed],
        allowedMentions: { parse: [] },
        nonce: row.id.replaceAll("-", "").slice(0, 24),
        enforceNonce: true,
      });
      await state("sent");
    } catch (error) {
      logger.warn(
        { ...errorDetails(error), eventId: row.id },
        "Audit delivery failed",
      );
      const transient =
        error instanceof DiscordAPIError &&
        (error.status === 429 || error.status >= 500);
      if (transient && claim.attempts < 4)
        await state("retry", 10000 * 2 ** (claim.attempts - 1));
      else await state("failed");
    }
    return row;
  }
  const write: AuditWriter = async (guild, event, language = "en") => {
    await store.initialize(guild.id);
    const row = await store.audit({ ...event, guildId: guild.id });
    if (!row) throw new Error("Audit insert returned no row");
    return deliver(guild, row, language);
  };
  async function drain(guild: Guild) {
    const due = lte(auditEvents.nextDeliveryAt, new Date());
    await store.db
      .update(auditEvents)
      .set({ delivery: "uncertain" })
      .where(
        and(
          eq(auditEvents.guildId, guild.id),
          eq(auditEvents.delivery, "sending"),
          due,
        ),
      );
    const rows = await store.db
      .select()
      .from(auditEvents)
      .where(
        and(
          eq(auditEvents.guildId, guild.id),
          inArray(auditEvents.delivery, ["pending", "retry"]),
          due,
        ),
      )
      .orderBy(asc(auditEvents.nextDeliveryAt))
      .limit(10);
    for (const row of rows) await deliver(guild, row, "en");
  }
  return Object.assign(write, { deliver, drain });
}
export type AuditWriter = (
  guild: Guild,
  event: Omit<Audit, "guildId">,
  language?: Language,
) => Promise<AuditRow>;
