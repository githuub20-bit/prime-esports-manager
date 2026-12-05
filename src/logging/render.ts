import { EmbedBuilder, PermissionsBitField, type Guild } from "discord.js";
import {
  displayChannel,
  displayMember,
  displayRole,
  entityDirectory,
  entityName,
} from "../discord/entities.js";
import { languageIndex, t } from "../localization/suite.js";
import { ui, type workflow } from "../localization/workflows.js";
import type { Language } from "../localization.js";
import type { SafeState } from "../db/suite.js";
import { safeUserText, snowflakePattern } from "../management/discord.js";
import { formatDuration } from "../management/duration.js";
import { stateLabel, timestamp, wording } from "../management/text.js";
import { categoryLabel, eventTitle, operationTitle } from "./labels.js";
import {
  actionLabel as autoActionLabel,
  outcomeLabel as autoOutcomeLabel,
  ruleLabel,
} from "../automod/labels.js";
import { actions as autoActions } from "../automod/policy.js";
import {
  registrationEventLabel,
  registrationLabel,
} from "../verification/registration-panel.js";
import {
  autoLogCategories,
  logCategories,
  type LogCategory,
} from "./events.js";

interface EventPresentation {
  referenceId?: string | null;
  category: string;
  action: string;
  createdAt: Date;
  actorId?: string | null;
  targetId?: string | null;
  eventKey?: string;
  reason?: string | null;
  outcome?: string;
  state?: SafeState | null;
  before?: SafeState | null;
  after?: SafeState | null;
}

export function eventColor(action: string, outcome?: string) {
  if (outcome === "failed" || outcome === "denied") return 0xb73342;
  if (outcome === "pending") return 0x2458b3;
  if (outcome === "expired") return 0x707a89;
  if (
    /expired|recovery|reconciled|delete|leave/.test(action.toLowerCase()) &&
    !["roleDelete", "messageDelete", "channelDelete"].includes(action)
  )
    return 0x707a89;
  if (
    [
      "remove",
      "cancel",
      "roleRemove",
      "roleDelete",
      "timeout",
      "kick",
      "ban",
      "purge",
      "messageDelete",
      "messageBulk",
      "channelDelete",
      "temporary.revoked",
      "lock",
    ].includes(action)
  )
    return 0xb73342;
  if (
    [
      "temp",
      "join",
      "voiceJoin",
      "voiceSwitch",
      "verificationClick",
      "verificationTest",
    ].includes(action)
  )
    return 0x2458b3;
  if (
    [
      "add",
      "roleAdd",
      "roleCreate",
      "channelCreate",
      "unban",
      "untimeout",
      "unlock",
    ].includes(action)
  )
    return 0x15856d;
  if (
    /update|change/i.test(action) ||
    [
      "warn",
      "extend",
      "shorten",
      "overwrite",
      "slowmode",
      "messageEdit",
      "nickname",
      "profile",
      "voiceState",
    ].includes(action)
  )
    return 0xd48b24;
  return 0x2458b3;
}
const labels: Readonly<Record<string, keyof typeof workflow>> = {
  count: "count",
  nickSet: "nickSet",
  avatarSet: "avatarSet",
  serverMute: "serverMute",
  serverDeaf: "serverDeaf",
  rate_limit_per_user: "slowmodeSeconds",
  position: "position",
  color: "roleColor",
  hoist: "displayed",
  mentionable: "mentionable",
  permissions: "permissions",
  allow: "allowedPermissions",
  deny: "deniedPermissions",
  overwrites: "overwrites",
  verification_level: "verificationLevel",
  verificationLevel: "verificationLevel",
};
const permissionLabels: Record<string, readonly [string, string, string]> = {
  ViewChannel: ["View channel", "Просмотр канала", "Kanala baxış"],
  SendMessages: ["Send messages", "Отправка сообщений", "Mesaj göndərmə"],
  ManageChannels: [
    "Manage channels",
    "Управление каналами",
    "Kanalları idarə etmə",
  ],
  ManageRoles: ["Manage roles", "Управление ролями", "Rolları idarə etmə"],
  ManageMessages: [
    "Manage messages",
    "Управление сообщениями",
    "Mesajları idarə etmə",
  ],
  Connect: ["Connect", "Подключение", "Qoşulma"],
  Speak: ["Speak", "Речь", "Danışma"],
  Administrator: ["Administrator", "Администратор", "Administrator"],
  ReadMessageHistory: [
    "Read message history",
    "Чтение истории сообщений",
    "Mesaj tarixçəsini oxuma",
  ],
};

export async function renderLog(
  guild: Guild,
  language: Language,
  event: EventPresentation,
) {
  const registration = event.category === "registration-logs";
  const outcomeLabel = event.action.startsWith("automod.")
    ? autoOutcomeLabel
    : stateLabel;
  const directory = entityDirectory(guild);
  const yes = (value: boolean) => ui(language, value ? "yes" : "no");
  const roleValue = async (ids: string) => {
    const selected = ids.split(",").filter((id) => snowflakePattern.test(id));
    const roles = await Promise.all(
      selected.slice(0, 5).map((id) => directory.role(id)),
    );
    return (
      roles.map((role) => displayRole(language, role)).join(", ") +
      (selected.length > 5 ? " …" : "")
    );
  };
  async function stateLines(state: SafeState | null | undefined) {
    if (!state) return "";
    const lines = await Promise.all(
      Object.entries(state).map(async ([key, value]) => {
        if (
          event.action.startsWith("announcement.") &&
          typeof value === "string"
        ) {
          if (key === "messageId" && snowflakePattern.test(value))
            return [ui(language, "message"), value];
          if (key === "capability" && /^announcement\.[a-z]+$/.test(value))
            return [
              wording(language, "staff"),
              value + (state.allowed ? " ✓" : " ×"),
            ];
        }
        if ((key === "roles" || key === "roleId") && typeof value === "string")
          return [wording(language, "role"), await roleValue(value)];
        if (
          [
            "channelId",
            "parent_id",
            "afk_channel_id",
            "system_channel_id",
          ].includes(key)
        ) {
          const names = {
            parent_id: ["Category", "Категория", "Kateqoriya"],
            afk_channel_id: ["AFK channel", "Канал AFK", "AFK kanalı"],
            system_channel_id: [
              "System channel",
              "Системный канал",
              "Sistem kanalı",
            ],
          } as const;
          const channelLabel =
            names[key as keyof typeof names]?.[languageIndex[language]] ??
            ui(language, "destination");
          return [
            channelLabel,
            value === null
              ? "—"
              : typeof value === "string"
                ? displayChannel(language, await directory.channel(value))
                : "",
          ];
        }
        if (key === "authorId" && typeof value === "string")
          return [
            wording(language, "actor"),
            displayMember(language, await directory.member(value)),
          ];
        if (
          key === "communication_disabled_until" &&
          (typeof value === "number" || value === null)
        ) {
          return [
            ui(language, "timeoutActive"),
            value === null
              ? ui(language, "unmarked")
              : timestamp(new Date(value)),
          ];
        }
        if (
          key === "result" &&
          typeof value === "string" &&
          /^deleted:\d+$/.test(value)
        )
          return [t(language, "deleted"), value.slice(8)];
        if (
          (key === "previousStatus" || key === "newStatus") &&
          typeof value === "string"
        ) {
          return [
            t(language, key === "previousStatus" ? "before" : "after"),
            stateLabel(language, value),
          ];
        }
        if (
          (key === "beforeSendMessages" || key === "afterSendMessages") &&
          (typeof value === "boolean" || value === null)
        ) {
          return [
            t(language, key === "beforeSendMessages" ? "before" : "after") +
              " · " +
              permissionLabels.SendMessages?.[languageIndex[language]],
            value === null ? ui(language, "unmarked") : yes(value),
          ];
        }
        if (
          (key === "heldBefore" || key === "heldAfter") &&
          typeof value === "boolean"
        ) {
          return [
            t(language, key === "heldBefore" ? "before" : "after"),
            ui(language, value ? "present" : "absent"),
          ];
        }
        if (
          key === "command" &&
          typeof value === "string" &&
          /^[a-z-]{1,32}$/.test(value)
        ) {
          const name = [
            "manager",
            "help",
            "status",
            "language",
            "role",
            "config",
            "warn",
            "warnings",
            "timeout",
            "untimeout",
            "kick",
            "ban",
            "unban",
            "purge",
            "slowmode",
            "lock",
            "unlock",
            "history",
            "case",
          ].includes(value);
          if (name)
            return [categoryLabel(language, "command-logs"), "/" + value];
          return [];
        }
        const label = Object.hasOwn(labels, key) ? labels[key] : undefined;
        if (!label) return [];
        if (typeof value === "boolean")
          return [ui(language, label), yes(value)];
        if (typeof value === "number" && Number.isFinite(value))
          return [
            ui(language, label),
            key === "color"
              ? "#" + value.toString(16).padStart(6, "0")
              : String(value),
          ];
        if (
          ["permissions", "allow", "deny"].includes(key) &&
          typeof value === "string" &&
          /^\d{1,24}$/.test(value)
        ) {
          const flags = new PermissionsBitField(BigInt(value)).toArray();
          const names = flags.flatMap((flag) =>
            permissionLabels[flag]
              ? [permissionLabels[flag][languageIndex[language]]]
              : [],
          );
          return [
            ui(language, label),
            names.length
              ? names.join(", ") + " (" + flags.length + ")"
              : String(flags.length),
          ];
        }
        if (key === "overwrites" && typeof value === "string")
          return [
            ui(language, label),
            String(value.split(",").filter(Boolean).length),
          ];
        return [];
      }),
    );
    return lines
      .filter(([label, value]) => label && value)
      .map(([label, value]) => label + " · " + value)
      .join("\n")
      .slice(0, 1024);
  }

  const roleTarget = [
    "roleCreate",
    "roleUpdate",
    "roleDelete",
    "configuration.roles",
    "configuration.staff",
    "announcement.permissions",
  ].includes(event.action);
  const channelTarget =
    (event.action.startsWith("announcement.") && !roleTarget) ||
    [
      "channelCreate",
      "channelUpdate",
      "channelDelete",
      "overwrite",
      "slowmode",
      "lock",
      "unlock",
      "purge",
      "messageBulk",
      "configuration.logs.set",
      "configuration.test",
    ].includes(event.action);
  const messageTarget =
    event.action === "messageDelete" || event.action === "messageEdit";
  const guildTarget =
    event.action === "guildUpdate" || event.targetId === guild.id;
  const snapshot =
    typeof event.state?.targetUsername === "string"
      ? event.state.targetUsername
      : undefined;
  const [actor, target, role, channel, before, after, context] =
    await Promise.all([
      directory.member(event.actorId ?? undefined),
      snapshot || roleTarget || channelTarget || messageTarget || guildTarget
        ? null
        : directory.member(event.targetId ?? undefined),
      roleTarget ? directory.role(event.targetId ?? undefined) : null,
      channelTarget ? directory.channel(event.targetId ?? undefined) : null,
      stateLines(event.before),
      stateLines(event.after),
      stateLines(event.state),
    ]);
  const embed = new EmbedBuilder()
    .setAuthor({ name: "Prime Tank eSports" })
    .setTitle(
      event.outcome && event.outcome !== "successful"
        ? outcomeLabel(language, event.outcome) +
            " · " +
            operationTitle(language, event.action)
        : eventTitle(language, event.action),
    )
    .setColor(eventColor(event.action, event.outcome))
    .setTimestamp(event.createdAt);
  if (
    [...logCategories, ...autoLogCategories].some(
      (category) => category === event.category,
    )
  )
    embed.setFooter({
      text: categoryLabel(language, event.category as LogCategory),
    });
  if (registration) {
    embed.setTitle(registrationEventLabel(language, event.action));
    embed.setFooter({ text: registrationLabel(language, "logs") });
    const nickname = event.state?.registeredNickname;
    const before = event.state?.priorNickname;
    if (typeof nickname === "string" && /^[A-Za-z0-9_.-]{3,15}$/.test(nickname))
      embed.addFields({
        name: registrationLabel(language, "nickname"),
        value:
          typeof before === "string" ? before + " → " + nickname : nickname,
      });
  }
  embed.addFields(
    {
      name: wording(language, "actor"),
      value: actor
        ? displayMember(language, actor)
        : event.actorId
          ? ui(language, "unavailableUser")
          : t(language, "auditUnknown"),
      inline: true,
    },
    {
      name: ui(language, "source"),
      value: ui(
        language,
        event.eventKey
          ? event.eventKey.startsWith("audit:")
            ? "sourceAudit"
            : "sourceEvent"
          : "sourceBot",
      ),
      inline: true,
    },
  );
  if (event.targetId) {
    const value = roleTarget
      ? displayRole(language, role)
      : channelTarget
        ? displayChannel(language, channel)
        : messageTarget
          ? ui(language, "message")
          : guildTarget
            ? entityName(guild.name)
            : snapshot
              ? [
                  ...new Set([
                    typeof event.state?.targetDisplayName === "string"
                      ? event.state.targetDisplayName
                      : snapshot,
                    snapshot,
                  ]),
                ]
                  .map(entityName)
                  .join(" · ") +
                " · " +
                event.targetId
              : target
                ? displayMember(language, target)
                : ui(language, "unavailableUser") + " · " + event.targetId;
    embed.addFields({ name: wording(language, "target"), value, inline: true });
  }
  const avatar =
    typeof event.state?.targetAvatar === "string"
      ? event.state.targetAvatar
      : target?.displayAvatarURL?.();
  if (avatar) embed.setThumbnail(avatar);
  if (event.outcome)
    embed.addFields({
      name: wording(language, "status"),
      value: outcomeLabel(language, event.outcome),
      inline: true,
    });
  if (event.action === "automod.incident" && event.referenceId) {
    const labels = {
      en: [
        "Incident ID",
        "Matched rules",
        "Severity",
        "Action attempted",
        "Confidence",
      ],
      ru: [
        "ID случая",
        "Сработавшие правила",
        "Тяжесть",
        "Попытка действия",
        "Уверенность",
      ],
      az: [
        "Hadisə ID-si",
        "İşə düşən qaydalar",
        "Ciddilik",
        "Nəzərdə tutulan tədbir",
        "Əminlik",
      ],
    } as const;
    const [incident, rules, severity, attempted, confidence] = labels[language];
    embed.addFields({ name: incident, value: event.referenceId });
    const details = { categories: rules, severity, attempted, confidence };
    for (const [key, name] of Object.entries(details)) {
      const value = event.state?.[key];
      if (value !== null && value !== undefined) {
        const action =
          key === "attempted" && autoActions.find((item) => item === value);
        const display = action
          ? autoActionLabel(language, action)
          : key === "categories"
            ? String(value)
                .split(", ")
                .map((category) => ruleLabel(language, category))
                .join(", ")
            : String(value);
        embed.addFields({
          name,
          value: display.slice(0, 240),
          inline: true,
        });
      }
    }
  }
  if (
    event.state?.caseNumber &&
    /^\d{1,19}$/.test(String(event.state.caseNumber))
  )
    embed.addFields({
      name: wording(language, "caseNumber"),
      value: "#" + event.state.caseNumber,
      inline: true,
    });
  if (
    event.action !== "automod.review" &&
    event.reason &&
    safeUserText(event.reason)
  )
    embed.addFields({
      name: wording(language, "reason"),
      value: event.reason.slice(0, 400),
    });
  if (typeof event.state?.duration === "number")
    embed.addFields({
      name: wording(language, "duration"),
      value: formatDuration(event.state.duration, language),
      inline: true,
    });
  if (
    typeof event.state?.expiresAt === "number" &&
    Number.isFinite(event.state.expiresAt)
  )
    embed.addFields({
      name: wording(language, "expires"),
      value: timestamp(new Date(event.state.expiresAt)),
      inline: true,
    });
  if (before) embed.addFields({ name: t(language, "before"), value: before });
  if (after) embed.addFields({ name: t(language, "after"), value: after });
  if (context)
    embed.addFields({ name: ui(language, "currentSelection"), value: context });
  return embed;
}
