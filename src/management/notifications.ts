import { DiscordAPIError, EmbedBuilder, type Guild } from "discord.js";
import { and, eq } from "drizzle-orm";
import type { Logger } from "pino";
import { auditEvents } from "../db/management.js";
import { entityName } from "../discord/entities.js";
import type { Language } from "../localization.js";
import {
  notificationLabel,
  notificationTitle,
  type NotificationTemplate,
} from "../localization/notifications.js";
import { errorDetails } from "../logger.js";
import { formatDuration } from "./duration.js";
import type { ManagementStore, Operation } from "./store.js";
import { timestamp } from "./text.js";

export const notificationActions = [
  "warn",
  "timeout",
  "untimeout",
  "kick",
  "ban",
  "unban",
  "add",
  "remove",
  "temp",
  "extend",
  "shorten",
  "cancel",
  "temporary.expired",
  "automod.delete",
] as const;

export type NotificationOptions = {
  actions: readonly string[];
  defaultLanguage: Language;
  getLanguage(guildId: string, userId: string): Promise<Language | undefined>;
  appealUrl?: string;
};

type Notice = Pick<
  Operation,
  "id" | "actorId" | "targetId" | "kind" | "caseNumber" | "expiresAt" | "data"
> & {
  completedAt?: Date;
  playerName?: string | undefined;
  automatic?: {
    category: "words" | "language" | "spam" | "links" | "mentions";
    deleted: boolean;
  };
};

const automaticCopy = {
  en: [
    "Automatic Moderation",
    "Category",
    "Channel",
    "Your message was removed.",
    "Offensive language",
    "Channel language",
    "Spam",
    "Links and advertisements",
    "Mass mentions",
  ],
  ru: [
    "Автомодерация",
    "Категория",
    "Канал",
    "Ваше сообщение удалено.",
    "Оскорбительная лексика",
    "Язык канала",
    "Спам",
    "Ссылки и реклама",
    "Массовые упоминания",
  ],
  az: [
    "Avtomatik moderasiya",
    "Kateqoriya",
    "Kanal",
    "Mesajınız silindi.",
    "Təhqiramiz ifadələr",
    "Kanalın dili",
    "Spam",
    "Keçidlər və reklam",
    "Kütləvi etiketləmə",
  ],
} as const;
const automaticCategory = {
  words: 4,
  language: 5,
  spam: 6,
  links: 7,
  mentions: 8,
} as const;

const colors = {
  "automod.delete": 0xc28522,
  "automod.reminder": 0x2458b3,
  warn: 0xc28522,
  mute: 0xb73342,
  timeout: 0xb73342,
  untimeout: 0x15856d,
  kick: 0xb73342,
  ban: 0xb73342,
  unban: 0x15856d,
  add: 0x4358ad,
  remove: 0x15856d,
  temp: 0x4358ad,
  extend: 0xc28522,
  shorten: 0xc28522,
  cancel: 0x15856d,
  "temporary.expired": 0x15856d,
} satisfies Record<NotificationTemplate, number>;

export function renderPlayerNotification(
  operation: Notice,
  language: Language,
  context: {
    guildName: string;
    icon?: string | null | undefined;
    playerName: string;
    roleName?: string | undefined;
  },
  appealUrl?: string,
  now = new Date(),
) {
  const kind = operation.kind as
    (typeof notificationActions)[number] | "automod.reminder";
  const template =
    kind === "temp" && context.roleName?.toLowerCase() === "muted"
      ? "mute"
      : kind;
  const label = (field: Parameters<typeof notificationLabel>[1]) =>
    notificationLabel(language, field);
  const embed = new EmbedBuilder()
    .setAuthor({
      name: context.guildName,
      ...(context.icon ? { iconURL: context.icon } : {}),
    })
    .setTitle(notificationTitle(language, template))
    .setColor(colors[template])
    .setFooter({ text: label("footer") })
    .setTimestamp(operation.completedAt ?? now);
  const add = (name: Parameters<typeof notificationLabel>[1], value: string) =>
    embed.addFields({ name: label(name), value, inline: true });
  add("player", entityName(context.playerName));
  if (context.roleName || operation.data.roleId)
    add(
      "role",
      context.roleName ? entityName(context.roleName) : operation.data.roleId!,
    );
  if (operation.caseNumber !== null) add("case", "#" + operation.caseNumber);
  if (operation.data.relatedId) add("assignment", operation.data.relatedId);
  else if (operation.caseNumber === null) add("reference", operation.id);

  const { duration, assignmentStartedAt, previousExpiresAt } = operation.data;
  const { expiresAt, completedAt } = operation;
  const changed = kind === "extend" || kind === "shorten";
  const expired = kind === "temporary.expired";
  const removed = ["cancel", "remove", "unban", "untimeout"].includes(kind);
  const durationLabel = (seconds: number) => formatDuration(seconds, language);
  if (assignmentStartedAt !== undefined)
    add("issued", timestamp(new Date(assignmentStartedAt)));
  else if (completedAt && !expired && !removed && !changed)
    add("issued", timestamp(completedAt));
  if (changed) {
    if (assignmentStartedAt !== undefined && previousExpiresAt !== undefined)
      add(
        "previous",
        durationLabel((previousExpiresAt - assignmentStartedAt) / 1000),
      );
    if (duration !== undefined)
      add(kind === "extend" ? "added" : "reduced", durationLabel(duration));
    if (assignmentStartedAt !== undefined && expiresAt)
      add(
        "total",
        durationLabel((expiresAt.getTime() - assignmentStartedAt) / 1000),
      );
  } else if (!removed && !expired && duration !== undefined) {
    add("original", durationLabel(duration));
  }
  if (previousExpiresAt !== undefined && (changed || kind === "cancel"))
    add("previousExpiry", timestamp(new Date(previousExpiresAt)));
  if (expiresAt && !removed) {
    add(changed ? "newExpiry" : "expires", timestamp(expiresAt));
    if (!expired && expiresAt > now)
      add("remaining", "<t:" + Math.floor(expiresAt.getTime() / 1000) + ":R>");
  }
  if ((expired || removed) && completedAt) add("ended", timestamp(completedAt));
  if (expired) add("status", label("expired"));
  else if (removed) add("status", label("removed"));
  else if (kind === "warn" || kind === "kick") add("status", label("recorded"));
  else if (kind === "ban" || (expiresAt && expiresAt > now))
    add("status", label("active"));
  if (appealUrl)
    embed.setDescription("[" + label("appeal") + "](" + appealUrl + ")");
  if (operation.automatic) {
    const copy = automaticCopy[language];
    embed.setTitle(copy[0] + " | " + notificationTitle(language, template));
    embed.addFields({
      name: copy[1],
      value: copy[automaticCategory[operation.automatic.category]],
      inline: true,
    });
    if (operation.data.channelId)
      embed.addFields({
        name: copy[2],
        value: "<#" + operation.data.channelId + ">",
        inline: true,
      });
    if (operation.automatic.deleted) {
      const appeal = appealUrl
        ? "\n[" + label("appeal") + "](" + appealUrl + ")"
        : "";
      embed.setDescription(copy[3] + appeal);
    }
    if (kind === "automod.reminder") {
      const description = {
        en: "Please follow the server rules and any language requirement for the channel.",
        ru: "Пожалуйста, соблюдайте правила сервера и языковые требования канала.",
        az: "Zəhmət olmasa, serverin qaydalarına və kanalın dil tələblərinə əməl edin.",
      }[language];
      embed.setDescription(
        description +
          (appealUrl ? "\n[" + label("appeal") + "](" + appealUrl + ")" : ""),
      );
    }
  }
  return embed;
}

export function createNotifications(
  store: ManagementStore,
  logger: Logger,
  options?: NotificationOptions,
) {
  return async (guild: Guild, operation: Notice) => {
    if (
      !options ||
      (!options.actions.includes(operation.kind) &&
        !(operation.automatic && operation.kind === "automod.reminder"))
    )
      return;
    try {
      // The operation or assignment UUID is the delivery claim and Discord nonce.
      const [claim] = await store.db
        .insert(auditEvents)
        .values({
          id: operation.id,
          guildId: guild.id,
          actorId: operation.actorId,
          targetId: operation.targetId,
          category: "system-logs",
          action: "notification." + operation.kind,
          referenceId: operation.id,
          outcome: "recorded",
          delivery: "notification_uncertain",
        })
        .onConflictDoNothing({ target: auditEvents.id })
        .returning({ id: auditEvents.id });
      if (!claim) return;
    } catch (error) {
      logger.warn(
        errorDetails(error),
        "Player notification could not be claimed",
      );
      return "failed" as const;
    }
    let outcome: "failed" | "blocked" | "sent" = "failed";
    try {
      const language =
        (await options
          .getLanguage(guild.id, operation.targetId)
          .catch((error) => {
            logger.warn(
              { ...errorDetails(error), operationId: operation.id },
              "Player notification language lookup failed",
            );
            return undefined;
          })) ?? options.defaultLanguage;
      const user = await guild.client.users.fetch(operation.targetId);
      const [member, role] = await Promise.all([
        operation.playerName
          ? undefined
          : guild.members?.fetch({ user: user.id }).catch(() => undefined),
        operation.data.roleId
          ? guild.roles?.fetch(operation.data.roleId).catch(() => undefined)
          : undefined,
      ]);
      const embed = renderPlayerNotification(
        operation,
        language,
        {
          guildName: guild.name,
          icon: guild.iconURL?.() ?? guild.client.user?.displayAvatarURL(),
          playerName:
            operation.playerName ??
            member?.displayName ??
            user.displayName ??
            operation.targetId,
          roleName: role?.name,
        },
        options.appealUrl,
      );
      await user.send({
        embeds: [embed],
        allowedMentions: { parse: [] },
        nonce: operation.id.replaceAll("-", "").slice(0, 24),
        enforceNonce: true,
      });
      outcome = "sent";
    } catch (error) {
      if (error instanceof DiscordAPIError && Number(error.code) === 50007)
        outcome = "blocked";
      logger.info(
        {
          ...errorDetails(error),
          operationId: operation.id,
          action: operation.kind,
          outcome,
          status: error instanceof DiscordAPIError ? error.status : undefined,
        },
        "Player notification could not be delivered",
      );
    }
    try {
      await store.db
        .update(auditEvents)
        .set({ delivery: "notification_" + outcome })
        .where(
          and(
            eq(auditEvents.guildId, guild.id),
            eq(auditEvents.id, operation.id),
          ),
        );
    } catch (error) {
      logger.warn(
        errorDetails(error),
        "Player notification outcome could not be recorded",
      );
    }
    return outcome;
  };
}

export type NotifyPlayer = ReturnType<typeof createNotifications>;
