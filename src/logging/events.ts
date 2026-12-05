import {
  AuditLogEvent as A,
  Events,
  PermissionFlagsBits as P,
  type Client,
  type Guild,
  type GuildAuditLogsEntry,
  type PartialUser,
  type User,
} from "discord.js";
import type { SafeState } from "../db/suite.js";

export const logCategories = [
  "member-logs",
  "role-logs",
  "moderation-logs",
  "message-logs",
  "voice-logs",
  "channel-logs",
  "server-logs",
  "command-logs",
  "system-logs",
  "verification-logs",
  "announcement-logs",
] as const;
export const autoLogCategories = [
  "automod-logs",
  "automod-deletion-logs",
  "automod-language-logs",
  "automod-spam-logs",
  "automod-link-logs",
  "automod-punishment-logs",
  "automod-config-logs",
  "automod-failure-logs",
] as const;
export type LogCategory =
  (typeof logCategories)[number] | (typeof autoLogCategories)[number];
export interface LogEvent {
  eventKey: string;
  category: LogCategory;
  action: string;
  actorId?: string;
  targetId?: string;
  before?: SafeState;
  after?: SafeState;
}
export type Emit = (guild: Guild, event: LogEvent) => void;

export const actions = {
  join: ["Member joined", "Участник присоединился", "Üzv serverə qoşuldu"],
  leave: ["Member left", "Участник покинул сервер", "Üzv serverdən ayrıldı"],
  nickname: ["Nickname changed", "Никнейм изменён", "Ləqəb dəyişdi"],
  profile: ["Profile changed", "Профиль изменён", "Profil dəyişdi"],
  roleAdd: ["Roles assigned", "Роли выданы", "Rollar verildi"],
  roleRemove: ["Roles removed", "Роли сняты", "Rollar geri alındı"],
  roleCreate: ["Role created", "Роль создана", "Rol yaradıldı"],
  roleUpdate: ["Role changed", "Роль изменена", "Rol dəyişdi"],
  roleDelete: ["Role deleted", "Роль удалена", "Rol silindi"],
  kick: ["Member kicked", "Участник исключён", "Üzv serverdən çıxarıldı"],
  ban: ["Member banned", "Участник заблокирован", "Üzv bloklandı"],
  unban: [
    "Member unbanned",
    "Пользователь разблокирован",
    "İstifadəçinin bloku açıldı",
  ],
  timeout: [
    "Timeout set",
    "Ограничение установлено",
    "Məhdudiyyət tətbiq edildi",
  ],
  untimeout: ["Timeout cleared", "Ограничение снято", "Məhdudiyyət götürüldü"],
  slowmode: [
    "Slowmode changed",
    "Медленный режим изменён",
    "Yavaş rejim dəyişdi",
  ],
  messageDelete: ["Message deleted", "Сообщение удалено", "Mesaj silindi"],
  messageEdit: ["Message edited", "Сообщение изменено", "Mesaj redaktə edildi"],
  messageBulk: ["Messages deleted", "Сообщения удалены", "Mesajlar silindi"],
  voiceJoin: [
    "Voice channel joined",
    "Вход в голосовой канал",
    "Səs kanalına qoşuldu",
  ],
  voiceLeave: [
    "Voice channel left",
    "Выход из голосового канала",
    "Səs kanalından ayrıldı",
  ],
  voiceSwitch: [
    "Voice channel switched",
    "Голосовой канал изменён",
    "Səs kanalı dəyişdi",
  ],
  voiceState: [
    "Server voice permissions changed",
    "Голосовые ограничения изменены",
    "Serverin səs icazələri dəyişdi",
  ],
  channelCreate: ["Channel created", "Канал создан", "Kanal yaradıldı"],
  channelDelete: ["Channel deleted", "Канал удалён", "Kanal silindi"],
  channelUpdate: ["Channel changed", "Канал изменён", "Kanal dəyişdi"],
  overwrite: [
    "Channel overwrite changed",
    "Права канала изменены",
    "Kanalın xüsusi icazələri dəyişdi",
  ],
  guildUpdate: [
    "Server settings changed",
    "Настройки сервера изменены",
    "Server ayarları dəyişdi",
  ],
  gatewayReady: [
    "Gateway connected",
    "Шлюз подключён",
    "Discord şlüzü qoşuldu",
  ],
  gatewayDown: [
    "Gateway interrupted",
    "Соединение со шлюзом прервано",
    "Discord şlüzü ilə əlaqə kəsildi",
  ],
  gatewayUp: [
    "Gateway session resumed",
    "Сеанс шлюза восстановлен",
    "Discord şlüzü sessiyası bərpa edildi",
  ],
  dbDown: [
    "Database unavailable",
    "База данных недоступна",
    "Verilənlər bazası əlçatan deyil",
  ],
  dbUp: [
    "Database recovered",
    "База данных восстановлена",
    "Verilənlər bazası yenidən əlçatandır",
  ],
  workerReady: [
    "Temporary role worker started",
    "Обработчик временных ролей запущен",
    "Müvəqqəti rol xidməti işə düşdü",
  ],
  workerError: [
    "Temporary role worker failed",
    "Ошибка обработчика временных ролей",
    "Müvəqqəti rol xidmətində xəta baş verdi",
  ],
  command: ["Command received", "Команда получена", "Əmr qəbul edildi"],
  commandError: [
    "Interaction failed",
    "Ошибка взаимодействия",
    "Qarşılıqlı əməliyyat baş tutmadı",
  ],
  commandDenied: [
    "Interaction denied",
    "Взаимодействие отклонено",
    "Əməliyyat rədd edildi",
  ],
  verificationClick: [
    "Verification requested",
    "Запрошена верификация",
    "Təsdiqləmə sorğusu",
  ],
  verificationTest: [
    "Verification simulation",
    "Симуляция верификации",
    "Təsdiqləmə sınağı",
  ],
  entrancePublish: [
    "Entrance published",
    "Вход опубликован",
    "Giriş mesajları dərc edildi",
  ],
  entranceEdit: [
    "Entrance settings changed",
    "Настройки входа изменены",
    "Giriş ayarları dəyişdi",
  ],
  caseUpdate: [
    "Moderation case updated",
    "Дело модерации обновлено",
    "Moderasiya işi yeniləndi",
  ],
  manualResolution: [
    "Manual operation review",
    "Ручная проверка операции",
    "Əməliyyatın əl ilə yoxlanması",
  ],
} as const;

const directAudit = new Map<number, [LogCategory, keyof typeof actions]>([
  [A.RoleCreate, ["role-logs", "roleCreate"]],
  [A.RoleUpdate, ["role-logs", "roleUpdate"]],
  [A.RoleDelete, ["role-logs", "roleDelete"]],
  [A.MemberKick, ["moderation-logs", "kick"]],
  [A.MemberBanAdd, ["moderation-logs", "ban"]],
  [A.MemberBanRemove, ["moderation-logs", "unban"]],
  [A.ChannelCreate, ["channel-logs", "channelCreate"]],
  [A.ChannelDelete, ["channel-logs", "channelDelete"]],
  [A.ChannelUpdate, ["channel-logs", "channelUpdate"]],
  [A.ChannelOverwriteCreate, ["channel-logs", "overwrite"]],
  [A.ChannelOverwriteUpdate, ["channel-logs", "overwrite"]],
  [A.ChannelOverwriteDelete, ["channel-logs", "overwrite"]],
  [A.GuildUpdate, ["server-logs", "guildUpdate"]],
]);
const typedChanges: Record<
  string,
  "number" | "boolean" | "id" | "date" | "bits"
> = {
  position: "number",
  color: "number",
  hoist: "boolean",
  mentionable: "boolean",
  type: "number",
  rate_limit_per_user: "number",
  verification_level: "number",
  explicit_content_filter: "number",
  default_message_notifications: "number",
  parent_id: "id",
  afk_channel_id: "id",
  system_channel_id: "id",
  communication_disabled_until: "date",
  permissions: "bits",
  allow: "bits",
  deny: "bits",
  nsfw: "boolean",
};
function safeChange(
  key: string,
  value: unknown,
): string | number | boolean | null | undefined {
  if (value === null) return null;
  const kind = typedChanges[key];
  if (kind === "number" && typeof value === "number" && Number.isFinite(value))
    return value;
  if (kind === "boolean" && typeof value === "boolean") return value;
  if (kind === "id" && typeof value === "string" && /^\d{17,20}$/.test(value))
    return value;
  if (kind === "bits" && typeof value === "string" && /^\d{1,24}$/.test(value))
    return value;
  if (
    kind === "date" &&
    typeof value === "string" &&
    Number.isFinite(Date.parse(value))
  )
    return Date.parse(value);
  return undefined;
}

export function normalizeAudit(
  entry: Pick<
    GuildAuditLogsEntry,
    "id" | "action" | "targetId" | "executorId"
  > & {
    readonly changes: readonly { key: string; old?: unknown; new?: unknown }[];
  },
  botId: string,
): LogEvent[] {
  if (entry.executorId === botId) return [];
  const base = {
    ...(entry.executorId ? { actorId: entry.executorId } : {}),
    ...(entry.targetId ? { targetId: entry.targetId } : {}),
  };
  if (entry.action === A.MemberRoleUpdate) {
    return entry.changes.flatMap((change) => {
      if (
        (change.key !== "$add" && change.key !== "$remove") ||
        !Array.isArray(change.new)
      )
        return [];
      const roles = change.new.flatMap((item: unknown) => {
        if (
          typeof item !== "object" ||
          !item ||
          !("id" in item) ||
          typeof item.id !== "string" ||
          !/^\d{17,20}$/.test(item.id)
        )
          return [];
        return [item.id];
      });
      if (!roles.length) return [];
      const add = change.key === "$add";
      return [
        {
          ...base,
          eventKey: "audit:" + entry.id + ":" + change.key,
          category: "role-logs" as const,
          action: add ? "roleAdd" : "roleRemove",
          ...(add
            ? { after: { roles: roles.join(",") } }
            : { before: { roles: roles.join(",") } }),
        },
      ];
    });
  }
  let chosen = directAudit.get(entry.action);
  const timeout = entry.changes.find(
    (change) => change.key === "communication_disabled_until",
  );
  if (entry.action === A.MemberUpdate && timeout)
    chosen = ["moderation-logs", timeout.new ? "timeout" : "untimeout"];
  if (
    entry.action === A.ChannelUpdate &&
    entry.changes.some((change) => change.key === "rate_limit_per_user")
  )
    chosen = ["moderation-logs", "slowmode"];
  if (!chosen) return [];
  const before: SafeState = {};
  const after: SafeState = {};
  for (const change of entry.changes) {
    const previous = safeChange(change.key, change.old);
    const next = safeChange(change.key, change.new);
    if (previous !== undefined) before[change.key] = previous;
    if (next !== undefined) after[change.key] = next;
  }
  return [
    {
      ...base,
      eventKey: "audit:" + entry.id,
      category: chosen[0],
      action: chosen[1],
      before,
      after,
    },
  ];
}

export function registerGatewayLogs(client: Client, emit: Emit) {
  const withoutAudit = (guild: Guild) =>
    !guild.members.me?.permissions.has(P.ViewAuditLog);
  const snapshot = (mask: bigint) => mask.toString();
  const recent = (key: string) => key + ":" + Math.floor(Date.now() / 2000);
  client.on(Events.GuildAuditLogEntryCreate, (entry, guild) => {
    for (const event of normalizeAudit(entry, client.user?.id ?? ""))
      emit(guild, event);
  });
  client.on(Events.GuildMemberAdd, (member) =>
    emit(member.guild, {
      eventKey:
        "join:" +
        member.id +
        ":" +
        (member.joinedTimestamp ?? recent("unknown")),
      category: "member-logs",
      action: "join",
      targetId: member.id,
    }),
  );
  client.on(Events.GuildMemberRemove, (member) =>
    emit(member.guild, {
      eventKey: recent("leave:" + member.id),
      category: "member-logs",
      action: "leave",
      targetId: member.id,
    }),
  );
  client.on(Events.GuildMemberUpdate, (old, member) => {
    if (!old.partial && withoutAudit(member.guild)) {
      const added = member.roles.cache
        .filter((role) => !old.roles.cache.has(role.id))
        .map((role) => role.id);
      const removed = old.roles.cache
        .filter((role) => !member.roles.cache.has(role.id))
        .map((role) => role.id);
      if (added.length)
        emit(member.guild, {
          eventKey: recent("role-add:" + member.id + ":" + added.join(",")),
          category: "role-logs",
          action: "roleAdd",
          targetId: member.id,
          after: { roles: added.join(",") },
        });
      if (removed.length)
        emit(member.guild, {
          eventKey: recent(
            "role-remove:" + member.id + ":" + removed.join(","),
          ),
          category: "role-logs",
          action: "roleRemove",
          targetId: member.id,
          before: { roles: removed.join(",") },
        });
    }
    if (!old.partial && old.nickname !== member.nickname)
      emit(member.guild, {
        eventKey: recent("nick:" + member.id),
        category: "member-logs",
        action: "nickname",
        targetId: member.id,
        before: { nickSet: !!old.nickname },
        after: { nickSet: !!member.nickname },
      });
    if (!old.partial && old.avatar !== member.avatar)
      emit(member.guild, {
        eventKey: recent("guild-avatar:" + member.id),
        category: "member-logs",
        action: "profile",
        targetId: member.id,
        before: { avatarSet: !!old.avatar },
        after: { avatarSet: !!member.avatar },
      });
  });
  client.on(Events.UserUpdate, (old: User | PartialUser, user: User) => {
    if (
      old.partial ||
      (old.avatar === user.avatar &&
        old.globalName === user.globalName &&
        old.username === user.username)
    )
      return;
    for (const guild of client.guilds.cache.values())
      if (guild.members.cache.has(user.id))
        emit(guild, {
          eventKey: recent("profile:" + user.id),
          category: "member-logs",
          action: "profile",
          targetId: user.id,
        });
  });
  client.on(Events.GuildRoleCreate, (role) => {
    if (withoutAudit(role.guild))
      emit(role.guild, {
        eventKey: "role-create:" + role.id,
        category: "role-logs",
        action: "roleCreate",
        targetId: role.id,
      });
  });
  client.on(Events.GuildRoleDelete, (role) => {
    if (withoutAudit(role.guild))
      emit(role.guild, {
        eventKey: "role-delete:" + role.id,
        category: "role-logs",
        action: "roleDelete",
        targetId: role.id,
      });
  });
  client.on(Events.GuildRoleUpdate, (old, role) => {
    if (withoutAudit(role.guild))
      emit(role.guild, {
        eventKey: recent("role-update:" + role.id),
        category: "role-logs",
        action: "roleUpdate",
        targetId: role.id,
        before: {
          permissions: snapshot(old.permissions.bitfield),
          color: old.color,
          position: old.position,
        },
        after: {
          permissions: snapshot(role.permissions.bitfield),
          color: role.color,
          position: role.position,
        },
      });
  });
  client.on(Events.GuildBanAdd, (ban) => {
    if (withoutAudit(ban.guild))
      emit(ban.guild, {
        eventKey: recent("ban:" + ban.user.id),
        category: "moderation-logs",
        action: "ban",
        targetId: ban.user.id,
      });
  });
  client.on(Events.GuildBanRemove, (ban) => {
    if (withoutAudit(ban.guild))
      emit(ban.guild, {
        eventKey: recent("unban:" + ban.user.id),
        category: "moderation-logs",
        action: "unban",
        targetId: ban.user.id,
      });
  });
  client.on(Events.ChannelCreate, (channel) => {
    if (withoutAudit(channel.guild))
      emit(channel.guild, {
        eventKey: "channel-create:" + channel.id,
        category: "channel-logs",
        action: "channelCreate",
        targetId: channel.id,
      });
  });
  client.on(Events.ChannelDelete, (channel) => {
    if ("guild" in channel && withoutAudit(channel.guild))
      emit(channel.guild, {
        eventKey: "channel-delete:" + channel.id,
        category: "channel-logs",
        action: "channelDelete",
        targetId: channel.id,
      });
  });
  client.on(Events.ChannelUpdate, (old, channel) => {
    if (!("guild" in channel) || !withoutAudit(channel.guild)) return;
    const key = (item: typeof old | typeof channel) =>
      "permissionOverwrites" in item
        ? item.permissionOverwrites.cache
            .map(
              (row) =>
                row.id + ":" + row.allow.bitfield + ":" + row.deny.bitfield,
            )
            .sort()
            .join(",")
        : null;
    const previous = key(old);
    const next = key(channel);
    const changed = previous !== next;
    emit(channel.guild, {
      eventKey: recent("channel-update:" + channel.id),
      category: "channel-logs",
      action: changed ? "overwrite" : "channelUpdate",
      targetId: channel.id,
      before: { overwrites: previous?.slice(0, 600) ?? null },
      after: { overwrites: next?.slice(0, 600) ?? null },
    });
  });
  client.on(Events.GuildUpdate, (old, guild) => {
    if (withoutAudit(guild))
      emit(guild, {
        eventKey: recent("guild-update:" + guild.id),
        category: "server-logs",
        action: "guildUpdate",
        targetId: guild.id,
        before: { verificationLevel: old.verificationLevel },
        after: { verificationLevel: guild.verificationLevel },
      });
  });
  client.on(Events.MessageDelete, (message) => {
    if (!message.guild || message.author?.bot) return;
    emit(message.guild, {
      eventKey: "delete:" + message.id,
      category: "message-logs",
      action: "messageDelete",
      targetId: message.id,
      ...(message.author
        ? {
            before: {
              authorId: message.author.id,
              channelId: message.channelId,
            },
          }
        : { before: { channelId: message.channelId } }),
    });
  });
  client.on(Events.MessageUpdate, (_, message) => {
    if (
      !message.guild ||
      message.author?.bot ||
      typeof message.editedTimestamp !== "number"
    )
      return;
    emit(message.guild, {
      eventKey: "edit:" + message.id + ":" + message.editedTimestamp,
      category: "message-logs",
      action: "messageEdit",
      targetId: message.id,
      after: { channelId: message.channelId },
    });
  });
  client.on(Events.MessageBulkDelete, (messages, channel) => {
    if (!("guild" in channel) || !channel.guild) return;
    const first = [...messages.keys()].sort()[0];
    if (first)
      emit(channel.guild, {
        eventKey: "bulk:" + first,
        category: "message-logs",
        action: "messageBulk",
        targetId: channel.id,
        after: { count: messages.size },
      });
  });
  client.on(Events.VoiceStateUpdate, (old, state) => {
    const swapped = old.channelId !== state.channelId;
    if (
      !swapped &&
      old.serverMute === state.serverMute &&
      old.serverDeaf === state.serverDeaf
    )
      return;
    const action = swapped
      ? old.channelId === null
        ? "voiceJoin"
        : state.channelId === null
          ? "voiceLeave"
          : "voiceSwitch"
      : "voiceState";
    emit(state.guild, {
      eventKey: recent(
        [
          "voice",
          state.id,
          old.channelId,
          state.channelId,
          state.serverMute,
          state.serverDeaf,
        ].join(":"),
      ),
      category: "voice-logs",
      action,
      targetId: state.id,
      before: {
        channelId: old.channelId,
        serverMute: old.serverMute,
        serverDeaf: old.serverDeaf,
      },
      after: {
        channelId: state.channelId,
        serverMute: state.serverMute,
        serverDeaf: state.serverDeaf,
      },
    });
  });
}
