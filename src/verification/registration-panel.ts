import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  LabelBuilder,
  ModalBuilder,
  StringSelectMenuBuilder,
  TextInputBuilder,
  TextInputStyle,
  UserSelectMenuBuilder,
  type ButtonInteraction,
  type Guild,
  type ModalSubmitInteraction,
  type StringSelectMenuInteraction,
  type UserSelectMenuInteraction,
} from "discord.js";
import type { Language } from "../localization.js";
import { capabilities, type Capability } from "../management/policy.js";
import { requireCondition, snowflakePattern } from "../management/discord.js";
import { customId, type PanelSession } from "../panel/session.js";
import type { RegistrationService } from "./registration.js";
import type { Registration } from "./registration-store.js";

const copy = {
  title: [
    "Verification Management",
    "Управление верификацией",
    "Qeydiyyatın idarə edilməsi",
  ],
  overview: ["Overview", "Обзор", "İcmal"],
  players: [
    "Registered Players",
    "Зарегистрированные игроки",
    "Qeydiyyatlı oyunçular",
  ],
  search: ["Search Player", "Поиск игрока", "Oyunçu axtarışı"],
  nickname: [
    "Change Game Nickname",
    "Изменить игровой ник",
    "Oyun ləqəbini dəyiş",
  ],
  history: [
    "Registration History",
    "История регистрации",
    "Qeydiyyat tarixçəsi",
  ],
  logs: ["Verification Logs", "Журнал верификации", "Qeydiyyat jurnalı"],
  stats: ["Statistics", "Статистика", "Statistika"],
  settings: [
    "Verification Settings",
    "Настройки верификации",
    "Qeydiyyat ayarları",
  ],
  restrict: ["Restricted Accounts", "Ограничения доступа", "Məhdud hesablar"],
  recover: ["Account Recovery", "Восстановление аккаунта", "Hesabın bərpası"],
  reset: ["Reset registration", "Сбросить регистрацию", "Qeydiyyatı sıfırla"],
  enable: ["Open registration", "Открыть регистрацию", "Qeydiyyatı aç"],
  disable: [
    "Pause registration",
    "Приостановить регистрацию",
    "Qeydiyyatı dayandır",
  ],
  next: ["Next", "Далее", "İrəli"],
  prev: ["Previous", "Назад", "Geri"],
  confirm: ["Confirm change", "Подтвердить изменение", "Dəyişikliyi təsdiqlə"],
  cancel: ["Cancel", "Отмена", "Ləğv et"],
  reason: ["Reason", "Причина", "Səbəb"],
  player: [
    "Choose a Discord member",
    "Выберите участника Discord",
    "Discord üzvünü seçin",
  ],
  id: [
    "Discord user ID",
    "ID пользователя Discord",
    "Discord istifadəçi ID-si",
  ],
  query: [
    "Discord ID, username or game nickname",
    "Discord ID, имя пользователя или игровой ник",
    "Discord ID, istifadəçi adı və ya oyun ləqəbi",
  ],
  noRows: ["No records", "Нет записей", "Qeyd yoxdur"],
  logChannel: [
    "Set private log channel",
    "Задать закрытый канал журнала",
    "Məxfi jurnal kanalını seç",
  ],
  channelId: ["Channel ID", "ID канала", "Kanal ID-si"],
  delegation: ["Delegate capability", "Делегировать право", "Səlahiyyət ver"],
  roleId: ["Role ID", "ID роли", "Rol ID-si"],
  capability: ["Capability", "Право", "Səlahiyyət"],
  decision: [
    "Policy (allow or deny)",
    "Правило (allow или deny)",
    "Qayda (allow və ya deny)",
  ],
  total: ["Registered", "Зарегистрировано", "Qeydiyyatda"],
  verified: ["Verified", "Верифицирован", "Təsdiqlənib"],
  pending: [
    "Pending synchronization",
    "Ожидает синхронизации",
    "Sinxronizasiya gözləyir",
  ],
  restricted: ["Restricted", "Доступ ограничен", "Məhdudlaşdırılıb"],
  today: ["Today (UTC)", "Сегодня (UTC)", "Bu gün (UTC)"],
  week: ["Last 7 days", "За 7 дней", "Son 7 gün"],
  month: ["Last 30 days", "За 30 дней", "Son 30 gün"],
  duplicate: ["Duplicate attempts", "Повторные попытки", "Təkrar cəhdlər"],
  corrections: ["Nickname corrections", "Изменения ников", "Ləqəb düzəlişləri"],
  roleStatus: ["Discord role", "Роль Discord", "Discord rolu"],
  active: ["Open", "Открыта", "Açıq"],
  paused: ["Paused", "Приостановлена", "Dayandırılıb"],
  review: [
    "Review the details before confirming.",
    "Проверьте сведения перед подтверждением.",
    "Təsdiqləməzdən əvvəl məlumatları yoxlayın.",
  ],
  taken: [
    "That nickname is already registered.",
    "Этот ник уже зарегистрирован.",
    "Bu ləqəb artıq qeydiyyatdadır.",
  ],
  selfReported: [
    "Self-reported nickname",
    "Ник указан игроком",
    "Ləqəbi oyunçu bəyan edib",
  ],
  official: ["Official account", "Официальный аккаунт", "Rəsmi hesab"],
  created: [
    "Registration created",
    "Регистрация создана",
    "Qeydiyyat yaradıldı",
  ],
  rejoin: ["Player rejoined", "Игрок вернулся", "Oyunçu yenidən qoşuldu"],
  "duplicate-user": [
    "Duplicate Discord account",
    "Повторный аккаунт Discord",
    "Təkrar Discord hesabı",
  ],
  "duplicate-nickname": [
    "Duplicate game nickname",
    "Занятый игровой ник",
    "Məşğul oyun ləqəbi",
  ],
  "role-failed": [
    "Role synchronization failed",
    "Не удалось обновить роль",
    "Rol sinxronizasiya edilmədi",
  ],
  "nickname-failed": [
    "Nickname synchronization failed",
    "Не удалось обновить ник",
    "Ləqəb sinxronizasiya edilmədi",
  ],
  "access-removed": ["Access removed", "Доступ отозван", "Giriş ləğv edildi"],
  "log-destination": [
    "Log destination changed",
    "Канал журнала обновлён",
    "Jurnal kanalı dəyişdi",
  ],
} as const;
const locales = { en: 0, ru: 1, az: 2 } as const;
export const registrationLabel = (language: Language, key: keyof typeof copy) =>
  copy[key][locales[language]];
export function registrationEventLabel(language: Language, action: string) {
  const key = action.replace(/^registration\./, "");
  return Object.hasOwn(copy, key)
    ? registrationLabel(language, key as keyof typeof copy)
    : registrationLabel(language, "title");
}
const tabs = [
  "overview",
  "players",
  "search",
  "nickname",
  "history",
  "logs",
  "stats",
  "settings",
  "restrict",
  "recover",
] as const;
type Tab = (typeof tabs)[number];
type Input =
  | ButtonInteraction
  | StringSelectMenuInteraction
  | UserSelectMenuInteraction
  | ModalSubmitInteraction;
const viewCap: Partial<Record<Tab, Capability>> = {
  search: "verification.search",
  nickname: "verification.nickname",
  history: "verification.history",
  logs: "verification.logs",
  restrict: "verification.restrict",
  recover: "verification.recover",
};
type State = {
  tab: Tab;
  page: number;
  target?: string;
  query?: string;
  pending?: { token: string; summary: string };
  feedback?: keyof typeof copy;
};
const stamp = (date: Date) => "<t:" + Math.floor(date.getTime() / 1000) + ":f>";

export function registrationPanel(service: RegistrationService) {
  const states = new WeakMap<PanelSession, State>();
  function state(session: PanelSession) {
    let data = states.get(session);
    if (!data) {
      data = { tab: "overview", page: 0 };
      states.set(session, data);
    }
    return data;
  }
  const actor = (session: PanelSession) => ({
    guildId: session.guildId,
    userId: session.owner,
  });
  const id = (session: PanelSession, key: string) =>
    customId(session, "verify-" + key);
  return {
    async render(
      guild: Guild,
      session: PanelSession,
      language: Language,
      allowed: (cap: Capability) => boolean,
    ) {
      const data = state(session);
      const t = (key: keyof typeof copy) => registrationLabel(language, key);
      const cap = viewCap[data.tab];
      if (cap && !allowed(cap)) data.tab = "overview";
      const nav = new StringSelectMenuBuilder()
        .setCustomId(id(session, "tab"))
        .addOptions(
          tabs
            .filter((tab) => !viewCap[tab] || allowed(viewCap[tab]!))
            .map((tab) => ({
              label: t(tab),
              value: tab,
              default: tab === data.tab,
            })),
        );
      const buttons: ButtonBuilder[] = [];
      const button = (
        key: string,
        label: keyof typeof copy,
        style = ButtonStyle.Secondary,
      ) =>
        buttons.push(
          new ButtonBuilder()
            .setCustomId(id(session, key))
            .setLabel(t(label))
            .setStyle(style),
        );
      const components: (
        | ActionRowBuilder<StringSelectMenuBuilder>
        | ActionRowBuilder<UserSelectMenuBuilder>
        | ActionRowBuilder<ButtonBuilder>
      )[] = [
        new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(nav),
      ];
      const principal = actor(session);
      let description: string;
      let more = false;
      if (["overview", "stats", "settings"].includes(data.tab)) {
        const stats = await service.overview(guild, principal);
        description = "**" + t(stats.enabled ? "active" : "paused") + "**";
        if (data.tab !== "settings")
          description +=
            "\n" +
            Object.entries(stats.totals)
              .map(([key, n]) => t(key as keyof typeof copy) + " · " + n)
              .join("\n");
        else {
          if (allowed("verification.settings"))
            button(
              "form-" + (stats.enabled ? "disable" : "enable"),
              stats.enabled ? "disable" : "enable",
              ButtonStyle.Primary,
            );
          if (allowed("configure")) button("form-delegate", "delegation");
        }
      } else if (data.tab === "history" || data.tab === "logs") {
        const rows = await service.history(
          guild,
          principal,
          data.page,
          data.tab === "history" ? data.target : undefined,
          data.tab === "logs",
        );
        more = rows.length > 5;
        description = rows
          .slice(0, 5)
          .map(
            (row) =>
              stamp(row.createdAt) +
              " · " +
              (Object.hasOwn(copy, row.action)
                ? t(row.action as keyof typeof copy)
                : row.action) +
              " · <@" +
              row.userId +
              "> · <@" +
              row.actorId +
              ">" +
              (row.before || row.nickname
                ? "\n" + [row.before, row.nickname].filter(Boolean).join(" → ")
                : "") +
              (row.reason ? "\n" + row.reason : ""),
          )
          .join("\n\n");
        if (data.tab === "logs") button("form-logs", "logChannel");
      } else {
        let rows: Registration[] = [];
        if (
          data.tab === "players" ||
          ((data.query || data.target) && allowed("verification.search"))
        )
          rows = await service.inspect(
            guild,
            principal,
            data.target ?? data.query,
            data.page,
          );
        else if (data.tab === "restrict" || data.tab === "recover")
          rows = await service.queue(
            guild,
            principal,
            data.page,
            data.tab === "restrict" ? "restricted" : "pending",
          );
        more = rows.length > 5;
        const lines = [];
        for (const row of rows.slice(0, 5)) {
          const role =
            data.tab === "search"
              ? await service.roleStatus(guild, principal, row.userId)
              : undefined;
          lines.push(
            "<@" +
              row.userId +
              "> · `" +
              row.userId +
              "` · **" +
              row.nickname +
              "** · " +
              t(row.status as keyof typeof copy) +
              "\n" +
              stamp(row.createdAt) +
              " → " +
              stamp(row.updatedAt) +
              " · " +
              t(row.source === "self_reported" ? "selfReported" : "official") +
              (role === undefined
                ? ""
                : " · " + t("roleStatus") + " " + (role ? "✓" : "—")),
          );
        }
        description = lines.join("\n\n");
        if (data.tab === "search") button("form-search", "search");
        if (["nickname", "restrict", "recover"].includes(data.tab))
          button("form-" + data.tab, data.tab, ButtonStyle.Primary);
        if (data.tab === "recover" && allowed("verification.reset"))
          button("form-reset", "reset", ButtonStyle.Danger);
      }
      if (data.pending) {
        buttons.length = 0;
        description = t("review") + "\n" + data.pending.summary;
        button("confirm", "confirm", ButtonStyle.Danger);
        button("cancel", "cancel");
      } else {
        if (data.page > 0) button("prev", "prev");
        if (more) button("next", "next");
        if (
          ["search", "history", "nickname", "restrict", "recover"].includes(
            data.tab,
          ) &&
          allowed("verification.search")
        )
          components.push(
            new ActionRowBuilder<UserSelectMenuBuilder>().addComponents(
              new UserSelectMenuBuilder()
                .setCustomId(id(session, "member"))
                .setPlaceholder(t("player")),
            ),
          );
      }
      if (buttons.length)
        components.push(
          new ActionRowBuilder<ButtonBuilder>().addComponents(...buttons),
        );
      return {
        title: t("title") + " · " + t(data.tab),
        description: (
          (data.feedback ? t(data.feedback) + "\n\n" : "") +
          (description || t("noRows"))
        ).slice(0, 3900),
        components,
      };
    },
    async handle(
      input: Input,
      guild: Guild,
      session: PanelSession,
      language: Language,
      action: string,
    ) {
      const data = state(session);
      const t = (key: keyof typeof copy) => registrationLabel(language, key);
      const principal = actor(session);
      await service.authorize(guild, principal, "verification.view");
      delete data.feedback;
      const fields = {
        search: ["search", "verification.search"],
        nickname: ["nickname", "verification.nickname"],
        recover: ["recover", "verification.recover"],
        restrict: ["restrict", "verification.restrict"],
        reset: ["reset", "verification.reset"],
        enable: ["enable", "verification.settings"],
        disable: ["disable", "verification.settings"],
        logs: ["logChannel", "verification.logs"],
        delegate: ["delegation", "configure"],
      } as const;
      if (input.isStringSelectMenu() && action === "verify-tab") {
        const selected = tabs.find((tab) => tab === input.values[0]);
        requireCondition(selected, "invalid");
        data.tab = selected;
        data.page = 0;
        delete data.pending;
      } else if (input.isUserSelectMenu() && action === "verify-member") {
        await service.authorize(guild, principal, "verification.search");
        requireCondition(input.values[0], "invalid");
        data.target = input.values[0];
        data.page = 0;
      } else if (input.isButton() && action.startsWith("verify-form-")) {
        const key = action.slice(12) as keyof typeof fields;
        requireCondition(Object.hasOwn(fields, key), "invalid");
        const [title, cap] = fields[key];
        await service.authorize(guild, principal, cap);
        const modal = new ModalBuilder()
          .setTitle(t(title))
          .setCustomId(id(session, "submit-" + key));
        const field = (
          name: string,
          label: keyof typeof copy,
          limit: number,
          value?: string,
        ) => {
          const part = new TextInputBuilder()
            .setCustomId(name)
            .setStyle(TextInputStyle.Short)
            .setRequired(true)
            .setMaxLength(limit);
          if (value) part.setValue(value);
          modal.addLabelComponents(
            new LabelBuilder().setLabel(t(label)).setTextInputComponent(part),
          );
        };
        if (key === "search") field("query", "query", 40);
        else if (key === "logs") field("channel", "channelId", 20);
        else if (key === "delegate") {
          field("role", "roleId", 20);
          field("cap", "capability", 40, "verification.view");
          field("decision", "decision", 5, "allow");
        } else if (key === "enable" || key === "disable")
          field("reason", "reason", 400);
        else {
          field("user", "id", 20, data.target);
          if (key === "nickname") field("nickname", "nickname", 15);
          field("reason", "reason", 400);
        }
        await input.showModal(modal);
        return "modal";
      } else if (input.isModalSubmit() && action.startsWith("verify-submit-")) {
        const key = action.slice(14) as keyof typeof fields;
        requireCondition(Object.hasOwn(fields, key), "invalid");
        await service.authorize(guild, principal, fields[key][1]);
        const value = (name: string) =>
          input.fields.getTextInputValue(name).trim();
        if (key === "search") {
          data.query = value("query");
          delete data.target;
          data.page = 0;
        } else if (key === "logs") {
          requireCondition(snowflakePattern.test(value("channel")), "invalid");
          await service.setLog(guild, principal, value("channel"));
        } else if (key === "delegate") {
          const capability = capabilities.find(
            (x) => x === value("cap") && x.startsWith("verification."),
          );
          requireCondition(
            snowflakePattern.test(value("role")) &&
              capability &&
              ["allow", "deny"].includes(value("decision")),
            "invalid",
          );
          await service.delegate(
            guild,
            principal,
            value("role"),
            capability,
            value("decision") === "allow",
          );
        } else if (key === "enable" || key === "disable") {
          await service.changeSetting(
            guild,
            principal,
            key === "enable",
            value("reason"),
          );
        } else {
          const user = value("user");
          const nickname = key === "nickname" ? value("nickname") : undefined;
          requireCondition(snowflakePattern.test(user), "invalid");
          const result = await service.prepare(
            guild,
            principal,
            user,
            key,
            value("reason"),
            nickname,
          );
          data.pending = {
            token: result.token,
            summary:
              t(key) +
              " · <@" +
              user +
              ">\n" +
              result.row.nickname +
              (nickname ? " → " + nickname : "") +
              "\n" +
              value("reason"),
          };
        }
      } else if (input.isButton() && action === "verify-confirm") {
        requireCondition(data.pending, "confirmationInvalid");
        const result = await service.confirm(
          guild,
          principal,
          data.pending.token,
        );
        delete data.pending;
        if (result === "taken") data.feedback = "taken";
        else requireCondition(result === "saved", "conflict");
      } else if (input.isButton() && action === "verify-cancel")
        delete data.pending;
      else if (input.isButton() && action === "verify-next") data.page++;
      else if (input.isButton() && action === "verify-prev")
        data.page = Math.max(0, data.page - 1);
      else requireCondition(false, "invalid");
      return "render";
    },
  };
}
