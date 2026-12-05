import {
  ChannelType,
  SlashCommandBuilder,
  type SlashCommandSubcommandBuilder,
} from "discord.js";
import type { Language } from "../localization.js";
import { categories } from "./audit.js";
import { capabilities } from "./policy.js";

const labels = {
  role: [
    "Manage roles and temporary assignments",
    "Управление ролями и временными назначениями",
  ],
  config: [
    "Configure guild policies and audit channels",
    "Настройка правил сервера и каналов аудита",
  ],
  warn: ["Record a warning", "Выдать предупреждение"],
  warnings: ["Read a member's warnings", "Просмотр предупреждений участника"],
  timeout: ["Restrict a member temporarily", "Временно ограничить участника"],
  untimeout: ["Remove a member's timeout", "Снять ограничение участника"],
  kick: ["Kick a member", "Исключить участника"],
  ban: ["Ban a member", "Заблокировать участника"],
  unban: ["Unban a user by ID", "Разблокировать пользователя по ID"],
  purge: ["Bulk-delete recent messages", "Удалить недавние сообщения"],
  slowmode: ["Set the channel slowmode", "Настроить медленный режим канала"],
  lock: [
    "Lock posting for everyone in this channel",
    "Запретить отправку сообщений роли @everyone",
  ],
  unlock: [
    "Restore the saved channel posting setting",
    "Восстановить сохранённое разрешение канала",
  ],
  history: [
    "Search a member's moderation history",
    "Поиск по истории модерации участника",
  ],
  case: ["View a moderation case by number", "Просмотр дела по номеру"],
} as const;
export type ManagementCommandName = keyof typeof labels;

const commandAz: Record<ManagementCommandName, string> = {
  role: "Rolları və müvəqqəti təyinatları idarə edin",
  config: "Server qaydalarını və jurnal kanallarını təyin edin",
  warn: "Xəbərdarlığı qeydə alın",
  warnings: "Üzvün xəbərdarlıqlarına baxın",
  timeout: "Üzvü müvəqqəti məhdudlaşdırın",
  untimeout: "Üzvün məhdudiyyətini götürün",
  kick: "Üzvü serverdən çıxarın",
  ban: "Üzvü bloklayın",
  unban: "İdentifikatorla istifadəçinin blokunu açın",
  purge: "Son mesajları toplu silin",
  slowmode: "Kanalın yavaş rejimini təyin edin",
  lock: "Kanalda @everyone üçün yazmağı məhdudlaşdırın",
  unlock: "Kanalın saxlanmış yazma icazəsini bərpa edin",
  history: "Üzvün moderasiya tarixçəsini axtarın",
  case: "Nömrə ilə moderasiya işinə baxın",
};
export function commandLabel(name: ManagementCommandName, language: Language) {
  return language === "az"
    ? commandAz[name]
    : labels[name][language === "ru" ? 1 : 0];
}
function command(name: ManagementCommandName) {
  return new SlashCommandBuilder()
    .setName(name)
    .setDescription(labels[name][0])
    .setDescriptionLocalization("ru", labels[name][1]);
}
type BuildOptions = SlashCommandSubcommandBuilder | SlashCommandBuilder;
function reason<T extends BuildOptions>(build: T) {
  build.addStringOption((o) =>
    o
      .setName("reason")
      .setDescription("Reason (5–400 characters)")
      .setDescriptionLocalization("ru", "Причина (5–400 символов)")
      .setRequired(true)
      .setMinLength(5)
      .setMaxLength(400),
  );
}
function user<T extends BuildOptions>(build: T, required = true) {
  build.addUserOption((o) =>
    o
      .setName("user")
      .setDescription("Target user")
      .setDescriptionLocalization("ru", "Участник")
      .setRequired(required),
  );
}
function role<T extends BuildOptions>(build: T, required = true) {
  build.addRoleOption((o) =>
    o
      .setName("role")
      .setDescription("Discord role")
      .setDescriptionLocalization("ru", "Роль Discord")
      .setRequired(required),
  );
}
function duration<T extends BuildOptions>(build: T) {
  build.addStringOption((o) =>
    o
      .setName("duration")
      .setDescription("Duration, for example 1d12h")
      .setDescriptionLocalization("ru", "Срок, например 1d12h")
      .setRequired(true)
      .setMaxLength(32),
  );
}
function id<T extends BuildOptions>(build: T, name: string) {
  build.addStringOption((o) =>
    o
      .setName(name)
      .setDescription("Identifier")
      .setDescriptionLocalization("ru", "Идентификатор")
      .setRequired(true)
      .setMaxLength(36),
  );
}

const roleCommand = command("role");
const roleDescriptions = {
  add: ["Add a permanent role", "Выдать постоянную роль"],
  remove: ["Remove a permanent role", "Снять постоянную роль"],
  info: ["Inspect a role", "Информация о роли"],
  list: ["List a member's roles", "Список ролей участника"],
  history: ["View role operations for a member", "История ролей участника"],
  temp: ["Assign a temporary role", "Выдать временную роль"],
  extend: ["Extend an assignment", "Продлить назначение"],
  shorten: ["Shorten an assignment", "Сократить назначение"],
  cancel: ["Cancel an assignment", "Отменить назначение"],
  active: [
    "List active assignments for a member",
    "Активные назначения участника",
  ],
  temporary: [
    "List guild temporary assignments",
    "Временные назначения сервера",
  ],
} as const;
for (const [name, descriptions] of Object.entries(roleDescriptions)) {
  roleCommand.addSubcommand((sub) => {
    sub
      .setName(name)
      .setDescription(descriptions[0])
      .setDescriptionLocalization("ru", descriptions[1]);
    if (["add", "remove", "list", "history", "temp", "active"].includes(name))
      user(sub);
    if (["add", "remove", "info", "temp"].includes(name)) role(sub);
    if (["extend", "shorten", "cancel"].includes(name)) id(sub, "assignment");
    if (["temp", "extend", "shorten"].includes(name)) duration(sub);
    if (["add", "remove", "temp", "extend", "shorten", "cancel"].includes(name))
      reason(sub);
    if (name === "temporary") {
      user(sub, false);
      role(sub, false);
      sub.addBooleanOption((option) =>
        option
          .setName("include-history")
          .setDescription("Include expired, cancelled and failed assignments")
          .setDescriptionLocalization(
            "ru",
            "Включить завершённые, отменённые и неудачные назначения",
          ),
      );
    }
    return sub;
  });
}

const config = command("config");
config.addSubcommandGroup((group) =>
  group
    .setName("logs")
    .setDescription("Audit destinations")
    .setDescriptionLocalization("ru", "Каналы аудита")
    .addSubcommand((sub) =>
      sub
        .setName("set")
        .setDescription("Set an audit destination")
        .setDescriptionLocalization("ru", "Задать канал аудита")
        .addStringOption((o) =>
          o
            .setName("category")
            .setDescription("Log category")
            .setDescriptionLocalization("ru", "Категория")
            .setRequired(true)
            .addChoices(...categories.map((value) => ({ name: value, value }))),
        )
        .addChannelOption((o) =>
          o
            .setName("channel")
            .setDescription("Destination channel")
            .setDescriptionLocalization("ru", "Целевой канал")
            .setRequired(true)
            .addChannelTypes(
              ChannelType.GuildText,
              ChannelType.GuildAnnouncement,
            ),
        ),
    )
    .addSubcommand((sub) =>
      sub
        .setName("view")
        .setDescription("List audit destinations")
        .setDescriptionLocalization("ru", "Показать каналы аудита"),
    )
    .addSubcommand((sub) =>
      sub
        .setName("test")
        .setDescription("Send a test audit event")
        .setDescriptionLocalization("ru", "Отправить пробное событие")
        .addStringOption((o) =>
          o
            .setName("category")
            .setDescription("Log category")
            .setDescriptionLocalization("ru", "Категория")
            .setRequired(true)
            .addChoices(...categories.map((value) => ({ name: value, value }))),
        ),
    ),
);
config.addSubcommand((sub) =>
  sub
    .setName("staff")
    .setDescription("View or set a staff permission")
    .setDescriptionLocalization("ru", "Просмотр и настройка прав сотрудников")
    .addRoleOption((o) =>
      o
        .setName("role")
        .setDescription("Discord role")
        .setDescriptionLocalization("ru", "Роль Discord"),
    )
    .addStringOption((o) =>
      o
        .setName("capability")
        .setDescription("Bot capability")
        .setDescriptionLocalization("ru", "Функция бота")
        .addChoices(
          ...capabilities
            .filter(
              (value) =>
                value !== "configure" &&
                !value.startsWith("automod.") &&
                !value.startsWith("verification."),
            )
            .map((value) => ({ name: value, value })),
        ),
    )
    .addBooleanOption((o) =>
      o
        .setName("allow")
        .setDescription("Allow or explicitly deny")
        .setDescriptionLocalization("ru", "Разрешить или явно запретить"),
    ),
);
config.addSubcommand((sub) =>
  sub
    .setName("roles")
    .setDescription("View or set role policies")
    .setDescriptionLocalization("ru", "Просмотр и настройка правил ролей")
    .addRoleOption((o) =>
      o
        .setName("role")
        .setDescription("Discord role")
        .setDescriptionLocalization("ru", "Роль Discord"),
    )
    .addBooleanOption((o) =>
      o
        .setName("assignable")
        .setDescription("Allow staff to assign this role")
        .setDescriptionLocalization("ru", "Разрешить выдачу роли"),
    )
    .addBooleanOption((o) =>
      o
        .setName("protected")
        .setDescription("Protect this role and its holders")
        .setDescriptionLocalization("ru", "Защитить роль и её участников"),
    ),
);

const moderation = (Object.keys(labels) as ManagementCommandName[])
  .filter((name) => name !== "role" && name !== "config")
  .map((name) => {
    const build = command(name);
    if (
      [
        "warn",
        "warnings",
        "timeout",
        "untimeout",
        "kick",
        "ban",
        "history",
      ].includes(name)
    )
      user(build);
    if (name === "unban") id(build, "user-id");
    if (name === "case") id(build, "id");
    if (name === "timeout" || name === "slowmode") duration(build);
    if (name === "purge")
      build.addIntegerOption((o) =>
        o
          .setName("amount")
          .setDescription("Number of recent messages (2–100)")
          .setDescriptionLocalization(
            "ru",
            "Количество недавних сообщений (2–100)",
          )
          .setRequired(true)
          .setMinValue(2)
          .setMaxValue(100),
      );
    if (!["warnings", "history", "case"].includes(name)) reason(build);
    return build;
  });
export const managementCommands = [roleCommand, config, ...moderation];
