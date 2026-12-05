import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ChannelSelectMenuBuilder,
  FileUploadBuilder,
  LabelBuilder,
  MessageFlags,
  ModalBuilder,
  StringSelectMenuBuilder,
  TextInputBuilder,
  TextInputStyle,
  UserSelectMenuBuilder,
  escapeMarkdown,
  PermissionFlagsBits as P,
  type ButtonInteraction,
  type ModalSubmitInteraction,
  type StringSelectMenuInteraction,
  type GuildMember,
} from "discord.js";
import { z } from "zod";
import {
  destinationChannelTypes,
  requireCondition,
  selectedTextChannel,
  snowflakePattern,
  uuidPattern,
} from "../management/discord.js";
import type { Capability } from "../management/policy.js";
import { autoLogCategories } from "../logging/events.js";
import { categoryLabel } from "../logging/labels.js";
import type { Language } from "../localization.js";
import { readDiscordAttachment } from "../discord/attachments.js";
import { caseLookupId } from "../management/panel.js";
import { actionLabel, outcomeLabel } from "./labels.js";
import { customId, type PanelSession } from "../panel/session.js";
import type { AutoModeration } from "./service.js";
import {
  actions,
  categories,
  dictionaryVersion,
  entry,
  modes,
  sections,
  starterPunishment,
  type Policy,
} from "./policy.js";

const labels = {
  title: ["Auto Moderation", "Автомодерация", "Avtomatik moderasiya"],
  overview: ["Overview", "Обзор", "İcmal"],
  rules: ["Moderation Rules", "Правила модерации", "Moderasiya qaydaları"],
  words: ["Prohibited Words", "Запрещённые слова", "Qadağan olunmuş sözlər"],
  language: ["Language Protection", "Языковые правила", "Dil qaydaları"],
  spam: [
    "Spam & Flood Protection",
    "Защита от спама и флуда",
    "Spam və fluddan qorunma",
  ],
  links: [
    "Link & Advertisement Protection",
    "Ссылки и реклама",
    "Keçidlər və reklam",
  ],
  mentions: [
    "Mention Protection",
    "Защита от массовых упоминаний",
    "Kütləvi etiketləmədən qorunma",
  ],
  punishment: ["Punishment Policies", "Правила наказаний", "Cəza qaydaları"],
  channels: ["Protected Channels", "Защищённые каналы", "Qorunan kanallar"],
  exemptions: ["Exemptions", "Исключения", "İstisnalar"],
  history: ["Violation History", "История нарушений", "Pozuntu tarixçəsi"],
  statistics: ["Statistics", "Статистика", "Statistika"],
  simulator: ["Rule Simulator", "Проверка правил", "Qayda sınağı"],
  settings: ["Settings", "Настройки", "Ayarlar"],
  disabled: ["Disabled", "Отключено", "Söndürülüb"],
  monitor: ["Monitor only", "Только наблюдение", "Yalnız müşahidə"],
  active: ["Active protection", "Активная защита", "Aktiv qoruma"],
  emergency: ["Disable now", "Отключить сейчас", "İndi söndür"],
  confirm: [
    "Confirm active protection",
    "Подтвердить активную защиту",
    "Aktiv qorumanı təsdiqlə",
  ],
  configure: ["Edit settings", "Изменить настройки", "Ayarları dəyiş"],
  export: ["Export privately", "Экспортировать приватно", "Məxfi ixrac et"],
  import: ["Import dictionary", "Импорт словаря", "Lüğəti idxal et"],
  search: ["Search", "Поиск", "Axtar"],
  word: [
    "Add, edit or remove entry",
    "Добавить, изменить или удалить",
    "Əlavə et, dəyiş və ya sil",
  ],
  logs: ["Log destination", "Канал журнала", "Jurnal kanalı"],
  delegate: ["Delegate capability", "Назначить полномочие", "Səlahiyyət ver"],
  review: ["Review incident", "Проверить случай", "Hadisəni yoxla"],
  openCase: [
    "Open moderation case",
    "Открыть дело модерации",
    "Moderasiya işini aç",
  ],
  simulate: ["Test sample", "Проверить образец", "Nümunəni yoxla"],
  input: ["Input (JSON)", "Данные (JSON)", "Məlumat (JSON)"],
  sample: ["Sample text", "Текст для проверки", "Sınaq mətni"],
  context: ["Context (JSON)", "Контекст (JSON)", "Kontekst (JSON)"],
  selectChannel: ["Channel", "Канал", "Kanal"],
  chooseLanguage: [
    "Set channel language",
    "Установить язык канала",
    "Kanalın dilini seç",
  ],
  unrestricted: ["Unrestricted", "Без ограничений", "Məhdudiyyətsiz"],
  allRules: [
    "All enabled rules",
    "Все включённые правила",
    "Bütün aktiv qaydalar",
  ],
  testAs: [
    "Test member (optional)",
    "Участник для проверки (необязательно)",
    "Sınaq üzvü (istəyə bağlı)",
  ],
  invalid: [
    "Check the input and try again.",
    "Проверьте введённые данные.",
    "Daxil etdiyiniz məlumatı yoxlayın.",
  ],
  empty: ["No records", "Записей нет", "Qeyd yoxdur"],
  intent: [
    "Message Content intent configured",
    "Доступ к содержимому сообщений настроен",
    "Mesaj məzmununa giriş sazlanıb",
  ],
  missing: [
    "Missing Discord permissions",
    "Недостающие права Discord",
    "Çatışmayan Discord icazələri",
  ],
  protected: [
    "Monitored channels",
    "Каналы под наблюдением",
    "İzlənən kanallar",
  ],
  all: [
    "All eligible channels",
    "Все подходящие каналы",
    "Bütün uyğun kanallar",
  ],
  pending: [
    "Active protection can delete messages and punish players. Confirm to continue.",
    "Активная защита может удалять сообщения и наказывать игроков. Подтвердите включение.",
    "Aktiv qoruma mesajları silə və oyunçuları cəzalandıra bilər. Davam etmək üçün təsdiqləyin.",
  ],
  today: ["Today (UTC)", "Сегодня (UTC)", "Bu gün (UTC)"],
  week: ["7 days", "7 дней", "7 gün"],
  month: ["30 days", "30 дней", "30 gün"],
  deleted: ["Messages removed", "Удалённые сообщения", "Silinən mesajlar"],
  warned: ["Warnings", "Предупреждения", "Xəbərdarlıqlar"],
  timedOut: ["Timeouts", "Ограничения общения", "Ünsiyyət məhdudiyyətləri"],
  falsePositive: [
    "False positives",
    "Ложные срабатывания",
    "Yanlış aşkarlamalar",
  ],
  failed: ["Enforcement failures", "Ошибки применения", "İcra xətaları"],
  recent: ["Recent activity", "Последние события", "Son hadisələr"],
  topRules: [
    "Most triggered rules",
    "Частые срабатывания",
    "Ən çox işə düşən qaydalar",
  ],
  topChannels: [
    "Most affected channels",
    "Каналы с частыми нарушениями",
    "Ən çox pozuntu qeydə alınan kanallar",
  ],
  starter: ["Load example", "Загрузить пример", "Nümunəni yüklə"],
  starterDraft: [
    "Preview. Open Edit settings to save this policy.",
    "Предпросмотр. Чтобы сохранить политику, откройте настройки.",
    "Önizləmə. Qaydanı saxlamaq üçün ayarları açın.",
  ],
  proposed: ["Configured action", "Настроенное действие", "Sazlanmış tədbir"],
  effective: [
    "Action in current mode",
    "Действие в текущем режиме",
    "Cari rejimdə tədbir",
  ],
  noMatch: [
    "No eligible rule matched.",
    "Подходящих совпадений нет.",
    "Uyğun qayda tapılmadı.",
  ],
  matched: ["Matched rules", "Сработавшие правила", "İşə düşən qaydalar"],
  normalized: [
    "Normalized sample",
    "Нормализованный образец",
    "Normallaşdırılmış nümunə",
  ],
  uncertainLanguage: [
    "Unknown or insufficient text",
    "Язык не определён",
    "Dil məlum deyil və ya mətn qısadır",
  ],
  mixedLanguage: ["Mixed languages", "Смешанный язык", "Qarışıq dillər"],
  escalationThreshold: [
    "Escalation threshold",
    "Порог усиления наказания",
    "Cəzanın sərtləşmə həddi",
  ],
  dictionary: [
    "Starter dictionary version",
    "Версия начального словаря",
    "İlkin lüğət versiyası",
  ],
} as const;
const languageIndex = { en: 0, ru: 1, az: 2 } as const;
const languageNames = {
  en: ["English", "Английский", "İngilis dili"],
  ru: ["Russian", "Русский", "Rus dili"],
  az: ["Azerbaijani", "Азербайджанский", "Azərbaycan dili"],
} as const;
export const copy = (language: Language, key: keyof typeof labels) =>
  labels[key][languageIndex[language]];
const tabs = [
  "overview",
  "rules",
  "words",
  "language",
  "spam",
  "links",
  "mentions",
  "punishment",
  "channels",
  "exemptions",
  "history",
  "statistics",
  "simulator",
  "settings",
] as const;
type Tab = (typeof tabs)[number];
const editable: Partial<Record<Tab, Capability>> = {
  rules: "automod.rules",
  words: "automod.words",
  language: "automod.language",
  spam: "automod.rules",
  links: "automod.rules",
  mentions: "automod.rules",
  punishment: "automod.punishment",
  channels: "automod.rules",
  exemptions: "automod.exemptions",
  settings: "automod.rules",
};
const id = z.string().regex(snowflakePattern);
const filter = z.strictObject({
  id: z.string().regex(uuidPattern).optional(),
  user: id.optional(),
  channel: id.optional(),
  category: z.enum(categories).optional(),
  severity: z.number().int().min(1).max(5).optional(),
  action: z.enum(actions).optional(),
  review: z.enum(["pending", "confirmed", "false-positive"]).optional(),
  after: z.iso
    .datetime()
    .transform((v) => new Date(v))
    .optional(),
  before: z.iso
    .datetime()
    .transform((v) => new Date(v))
    .optional(),
  page: z.number().int().min(0).max(1000).optional(),
  evidence: z.boolean().optional(),
});
type Filter = z.output<typeof filter>;
type State = {
  tab: Tab;
  confirmation?: { revision: number; until: number };
  search?: string;
  filter?: Filter;
  result?: string;
  starterDraft?: boolean;
};
type Input =
  ButtonInteraction | ModalSubmitInteraction | StringSelectMenuInteraction;

function json(text: string) {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    requireCondition(false, "invalid");
  }
}
const line = (name: string, value: unknown) =>
  "**" + name + "** · " + String(value);
const code = (value: unknown) =>
  "```json\n" +
  JSON.stringify(value, null, 2).replaceAll("`", "\\u0060").slice(0, 3200) +
  "\n```";

export function autoPanel(service: AutoModeration) {
  const states = new WeakMap<PanelSession, State>();
  function state(session: PanelSession) {
    const current = states.get(session) ?? { tab: "overview" as const };
    states.set(session, current);
    return current;
  }
  const actorFor = (session: PanelSession) => ({
    guildId: session.guildId,
    userId: session.owner,
  });

  return {
    async render(
      actor: GuildMember,
      session: PanelSession,
      language: Language,
      allowed: (cap: Capability) => boolean,
    ) {
      const { guild } = actor;
      const principal = actorFor(session);
      const { policy } = await service.read(guild, principal);
      const current = state(session);
      const t = (key: keyof typeof labels) => copy(language, key);
      const tab = current.tab;
      const nav = new StringSelectMenuBuilder()
        .setCustomId(customId(session, "auto-tab"))
        .addOptions(
          tabs
            .filter((key) => key !== "history" || allowed("automod.history"))
            .filter((key) => key !== "simulator" || allowed("automod.simulate"))
            .map((key) => ({
              label: t(key),
              value: key,
              default: key === tab,
            })),
        );
      const buttons: ButtonBuilder[] = [];
      const button = (
        action: string,
        label: keyof typeof labels,
        style = ButtonStyle.Secondary,
      ) =>
        buttons.push(
          new ButtonBuilder()
            .setCustomId(customId(session, "auto-" + action))
            .setLabel(t(label))
            .setStyle(style),
        );
      let description: string;
      if (tab === "overview" || tab === "statistics") {
        const stats = await service.stats(guild, principal);
        const lines =
          stats && tab === "statistics"
            ? (
                [
                  "today",
                  "week",
                  "month",
                  "deleted",
                  "warned",
                  "timedOut",
                  "falsePositive",
                  "failed",
                ] as const
              ).map((key) => line(t(key), stats[key]))
            : [];
        if (tab === "overview") {
          const bot = guild.members.me;
          const monitored = guild.channels.cache.filter(
            (channel) =>
              channel.isTextBased() &&
              (!policy.channels.include.length ||
                policy.channels.include.includes(channel.id) ||
                (channel.isThread() &&
                  policy.channels.include.includes(channel.parentId ?? ""))) &&
              !policy.channels.exclude.includes(channel.id) &&
              !(
                channel.isThread() &&
                policy.channels.exclude.includes(channel.parentId ?? "")
              ),
          );
          const required = [
            "ViewChannel",
            "ReadMessageHistory",
            "ManageMessages",
            "SendMessages",
            "EmbedLinks",
            "ModerateMembers",
          ] as const;
          const missing = required.filter(
            (key) =>
              !bot ||
              !bot.permissions.has(P[key]) ||
              (key !== "ModerateMembers" &&
                monitored.some(
                  (channel) =>
                    !channel
                      .permissionsFor(bot)
                      .has(
                        channel.isThread() && key === "SendMessages"
                          ? P.SendMessagesInThreads
                          : P[key],
                      ),
                )),
          );
          lines.unshift(
            t(policy.mode),
            line(t("intent"), service.intent ? "✓" : "✗"),
            line(
              t("rules"),
              categories
                .filter((key) => policy.rules[key].enabled)
                .map(t)
                .join(", ") || "—",
            ),
            line(
              t("protected"),
              policy.channels.include.length
                ? policy.channels.include
                    .slice(0, 12)
                    .map((value) => "<#" + value + ">")
                    .join(" ")
                : t("all"),
            ),
            line(t("missing"), missing.join(", ") || "—"),
          );
          if (stats)
            lines.push(
              line(t("today"), stats.today),
              line(t("deleted"), stats.deletedToday),
              line(t("warned"), stats.warnedToday),
              line(t("timedOut"), stats.timedOutToday),
            );
          if (allowed("automod.history")) {
            const recent = await service.inspect(guild, principal, {}, false);
            lines.push(
              line(
                t("recent"),
                recent
                  .slice(0, 3)
                  .map(
                    (row) =>
                      "<#" +
                      row.channelId +
                      "> · " +
                      row.matches.map((match) => t(match.category)).join(", "),
                  )
                  .join("\n") || "—",
              ),
            );
          }
          if (allowed("automod.mode"))
            button("disable", "emergency", ButtonStyle.Danger);
        } else if (stats) {
          lines.push(
            line(
              t("topRules"),
              stats.rules
                .map(
                  (row) =>
                    (categories.find((key) => key === row.category)
                      ? t(row.category as (typeof categories)[number])
                      : "—") +
                    " (" +
                    row.count +
                    ")",
                )
                .join(", ") || "—",
            ),
            line(
              t("topChannels"),
              stats.channels
                .map((row) => "<#" + row.id + "> (" + row.count + ")")
                .join(", ") || "—",
            ),
          );
        }
        description = lines.join("\n");
      } else if (tab === "history") {
        const { evidence = false, ...query } = current.filter ?? {};
        const rows = await service.inspect(
          guild,
          principal,
          query,
          evidence && allowed("automod.evidence"),
        );
        description = rows
          .map((row) =>
            [
              "`" +
                row.id +
                "` · <@" +
                row.userId +
                "> · <#" +
                row.channelId +
                "> · <t:" +
                Math.floor(row.createdAt.getTime() / 1000) +
                ":f>",
              row.matches.map((match) => t(match.category)).join(", ") +
                " · " +
                row.severity +
                " · " +
                actionLabel(language, row.action) +
                " · " +
                outcomeLabel(language, row.status) +
                " · " +
                outcomeLabel(language, row.review) +
                (row.caseNumber ? " · #" + row.caseNumber : ""),
              row.evidence
                ? escapeMarkdown(row.evidence).replaceAll("@", "@\u200b")
                : "",
            ]
              .filter(Boolean)
              .join("\n"),
          )
          .join("\n\n");
        button("form-filter", "search");
        if (allowed("automod.review")) button("form-review", "review");
        if (allowed("moderation.read") && rows.some((row) => row.caseNumber)) {
          buttons.push(
            new ButtonBuilder()
              .setCustomId(caseLookupId)
              .setLabel(t("openCase"))
              .setStyle(ButtonStyle.Secondary),
          );
        }
      } else if (tab === "simulator") {
        requireCondition(allowed("automod.simulate"));
        description = current.result ?? "";
        button("form-simulator", "simulate");
      } else if (tab === "words") {
        if (allowed("automod.words")) {
          const words = policy.words.filter(
            (word) =>
              !current.search ||
              word.term.toLowerCase().includes(current.search),
          );
          description =
            line(t("dictionary"), dictionaryVersion) +
            " · " +
            words.length +
            "\n" +
            words
              .slice(0, 15)
              .map(
                (word) =>
                  (word.enabled ? "✓" : "–") +
                  " " +
                  escapeMarkdown(word.term).replaceAll("@", "@\u200b") +
                  " · " +
                  word.language +
                  " · " +
                  word.kind +
                  " · " +
                  word.severity,
              )
              .join("\n");
          button("form-word", "word");
          button("form-search", "search");
          button("export", "export");
          button("form-import", "import");
        } else description = line(t("dictionary"), dictionaryVersion);
      } else {
        description = code(policy[tab]);
        if (tab === "language" && allowed("automod.language"))
          button("form-channel-language", "chooseLanguage");
        if (tab === "punishment" && allowed("automod.punishment")) {
          button("starter", "starter");
          if (current.starterDraft)
            description = t("starterDraft") + "\n" + code(starterPunishment);
        }
        if (tab === "settings") {
          if (allowed("automod.logs")) {
            button("form-logs", "logs");
            description += "\n" + autoLogLabels(language);
          }
          if (allowed("configure")) button("form-delegate", "delegate");
          if (allowed("automod.mode")) {
            button("monitor", "monitor");
            button(
              current.confirmation ? "confirm" : "active",
              current.confirmation ? "confirm" : "active",
              ButtonStyle.Danger,
            );
            if (current.confirmation)
              description = t("pending") + "\n" + description;
          }
        }
      }
      const cap = editable[tab];
      if (cap && allowed(cap)) button("form-edit", "configure");
      const components: (
        | ActionRowBuilder<StringSelectMenuBuilder>
        | ActionRowBuilder<ButtonBuilder>
      )[] = [
        new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(nav),
      ];
      if (buttons.length)
        components.push(
          new ActionRowBuilder<ButtonBuilder>().addComponents(buttons),
        );
      return {
        title: t(tab),
        description: description.slice(0, 4000) || t("empty"),
        components,
      };
    },
    async handle(
      input: Input,
      actor: GuildMember,
      session: PanelSession,
      language: Language,
      route: string,
    ) {
      const { guild } = actor;
      const principal = actorFor(session);
      const current = state(session);
      const t = (key: keyof typeof labels) => copy(language, key);
      const { policy, revision } = await service.read(guild, principal);
      const tab = current.tab;
      const cap = editable[tab];
      const save = (
        section: keyof Policy,
        value: unknown,
        expected = revision,
        confirm = false,
      ) =>
        service.save(
          guild,
          principal,
          expected,
          { ...policy, [section]: value },
          section,
          confirm,
        );
      if (input.isStringSelectMenu() && route === "auto-tab") {
        const selected = tabs.find((value) => value === input.values[0]);
        requireCondition(selected, "invalid");
        current.tab = selected;
        delete current.confirmation;
        delete current.result;
        delete current.starterDraft;
      } else if (input.isButton() && route.startsWith("auto-form-")) {
        const form = route.slice(10);
        const keys = {
          edit: ["configure", cap],
          word: ["word", "automod.words"],
          search: ["search", "automod.words"],
          import: ["import", "automod.words"],
          logs: ["logs", "automod.logs"],
          delegate: ["delegate", "configure"],
          filter: ["search", "automod.history"],
          review: ["review", "automod.review"],
          simulator: ["simulate", "automod.simulate"],
          "channel-language": ["chooseLanguage", "automod.language"],
        } as const;
        const config = keys[form as keyof typeof keys];
        requireCondition(Object.hasOwn(keys, form) && config?.[1]);
        await service.authorize(guild, principal, config[1]);
        const modal = new ModalBuilder()
          .setTitle(t(config[0]))
          .setCustomId(
            customId(
              session,
              "auto-submit-" + form,
              [revision, session.revision, tab].join("."),
            ),
          );
        const field = (
          id: string,
          label: string,
          max: number,
          value?: string,
        ) => {
          const builder = new TextInputBuilder()
            .setCustomId(id)
            .setStyle(TextInputStyle.Paragraph)
            .setMaxLength(max)
            .setRequired(true);
          if (value && value.length <= max) builder.setValue(value);
          modal.addLabelComponents(
            new LabelBuilder().setLabel(label).setTextInputComponent(builder),
          );
        };
        const select = (
          id: string,
          label: string,
          options: { label: string; value: string }[],
        ) =>
          modal.addLabelComponents(
            new LabelBuilder()
              .setLabel(label)
              .setStringSelectMenuComponent(
                new StringSelectMenuBuilder()
                  .setCustomId(id)
                  .addOptions(options)
                  .setRequired(true),
              ),
          );
        const channelField = () =>
          modal.addLabelComponents(
            new LabelBuilder()
              .setLabel(t("selectChannel"))
              .setChannelSelectMenuComponent(
                new ChannelSelectMenuBuilder()
                  .setCustomId("pick-channel")
                  .addChannelTypes(...destinationChannelTypes)
                  .setRequired(true),
              ),
          );
        const examples: Record<string, unknown> = {
          word: {
            term: "",
            previous: "",
            language: "en",
            kind: "custom",
            enabled: true,
            severity: 2,
            remove: false,
          },
          filter: {},
          review: { id: "", decision: "confirmed", point: false, note: "" },
          logs: { category: "automod-logs", channel: "" },
          delegate: { role: "", capability: "automod.view", allow: true },
        };
        if (form === "import") {
          modal.addLabelComponents(
            new LabelBuilder()
              .setLabel(t("import"))
              .setFileUploadComponent(
                new FileUploadBuilder()
                  .setCustomId("dictionary")
                  .setMinValues(1)
                  .setMaxValues(1)
                  .setRequired(true),
              ),
          );
        } else if (form === "simulator") {
          field("sample", t("sample"), 2000);
          channelField();
          select("rule", t("rules"), [
            { label: t("allRules"), value: "all" },
            ...categories.map((key) => ({ label: t(key), value: key })),
          ]);
          modal.addLabelComponents(
            new LabelBuilder()
              .setLabel(t("testAs"))
              .setUserSelectMenuComponent(
                new UserSelectMenuBuilder()
                  .setCustomId("test-member")
                  .setRequired(false)
                  .setMinValues(0),
              ),
          );
        } else if (form === "channel-language") {
          channelField();
          select("language", t("language"), [
            { label: t("unrestricted"), value: "none" },
            ...(["en", "ru", "az"] as const).map((value) => ({
              label: languageNames[value][languageIndex[language]],
              value,
            })),
          ]);
        } else if (form === "search")
          field("data", t("search"), 80, current.search || "*");
        else
          field(
            "data",
            t("input"),
            4000,
            JSON.stringify(
              form === "edit" && tab in sections
                ? tab === "punishment" && current.starterDraft
                  ? starterPunishment
                  : policy[tab as keyof typeof sections]
                : examples[form],
              null,
              2,
            ),
          );
        await input.showModal(modal);
        return "modal";
      } else if (input.isModalSubmit() && route.startsWith("auto-submit-")) {
        const form = route.slice(12);
        const [expectedText, panelRevision, formTab] =
          input.customId.split(":")[3]?.split(".") ?? [];
        const expected = Number(expectedText);
        requireCondition(
          Number.isInteger(expected) &&
            Number(panelRevision) === session.revision &&
            formTab === tab,
          "conflict",
        );
        if (form === "import") {
          await service.authorize(guild, principal, "automod.words");
          const file = input.fields
            .getUploadedFiles("dictionary", true)
            .first();
          requireCondition(file && file.name.endsWith(".json"), "invalid");
          const content = await readDiscordAttachment(file, 256 * 1024);
          requireCondition(content, "invalid");
          const words = sections.words.parse(
            json(new TextDecoder("utf-8", { fatal: true }).decode(content)),
          );
          await save("words", words, expected);
        } else if (form === "search") {
          await service.authorize(guild, principal, "automod.words");
          const search = input.fields.getTextInputValue("data");
          current.search = search === "*" ? "" : search.trim().toLowerCase();
        } else if (form === "channel-language") {
          await service.authorize(guild, principal, "automod.language");
          const channelId = id.parse(
            input.fields.getSelectedChannels("pick-channel", true).firstKey(),
          );
          await selectedTextChannel(guild, actor, channelId);
          const selected = z
            .enum(["none", "en", "ru", "az"])
            .parse(input.fields.getStringSelectValues("language")[0]);
          const channels = { ...policy.language.channels };
          if (selected === "none") delete channels[channelId];
          else channels[channelId] = selected;
          await save("language", { ...policy.language, channels }, expected);
        } else {
          const value =
            form === "simulator"
              ? null
              : json(input.fields.getTextInputValue("data"));
          if (form === "edit") {
            requireCondition(cap && tab in sections, "invalid");
            const section = tab as keyof typeof sections;
            await save(section, sections[section].parse(value), expected);
            delete current.starterDraft;
          } else if (form === "word") {
            await service.authorize(guild, principal, "automod.words");
            const item = entry
              .extend({
                previous: z.string().max(80).optional(),
                remove: z.boolean().optional(),
              })
              .parse(value);
            const { previous, remove, ...word } = item;
            const term = (previous || word.term).toLowerCase();
            const words = policy.words.filter(
              (prior) =>
                prior.term.toLowerCase() !== term ||
                prior.language !== word.language,
            );
            await save("words", remove ? words : [...words, word], expected);
          } else if (form === "filter") {
            const requested = filter.parse(value);
            await service.inspect(
              guild,
              principal,
              requested,
              requested.evidence ?? false,
            );
            current.filter = requested;
          } else if (form === "review") {
            const request = z
              .strictObject({
                id: z.string().regex(uuidPattern),
                decision: z.enum(["confirmed", "false-positive"]),
                point: z.boolean(),
                note: z.string().max(400),
              })
              .parse(value);
            requireCondition(
              await service.review(
                guild,
                principal,
                request.id,
                request.decision,
                request.point,
                request.note,
              ),
              "missing",
            );
          } else if (form === "simulator") {
            await service.authorize(guild, principal, "automod.simulate");
            const channel = await selectedTextChannel(
              guild,
              actor,
              id.parse(
                input.fields
                  .getSelectedChannels("pick-channel", true)
                  .firstKey(),
              ),
            );
            const rule = categories.find(
              (key) => key === input.fields.getStringSelectValues("rule")[0],
            );
            const selectedUser = input.fields
              .getSelectedUsers("test-member")
              ?.firstKey();
            const target = selectedUser
              ? await guild.members.fetch({ user: selectedUser, force: true })
              : actor;
            const sample = input.fields.getTextInputValue("sample");
            const result = await service.simulate(
              guild,
              principal,
              {
                text: sample,
                channel: channel.id,
                category: channel.parentId ?? undefined,
                user: target.id,
                roles: [...target.roles.cache.keys()],
                usersMentioned: new Set(sample.match(/<@!?\d+>/g)).size,
                rolesMentioned: new Set(sample.match(/<@&\d+>/g)).size,
                massMention: /@(?:everyone|here)\b/.test(sample),
              },
              rule,
            );
            const languages = {
              ...languageNames,
              unknown: [
                t("uncertainLanguage"),
                t("uncertainLanguage"),
                t("uncertainLanguage"),
              ],
              mixed: [
                t("mixedLanguage"),
                t("mixedLanguage"),
                t("mixedLanguage"),
              ],
            } as const;
            const detected =
              languages[result.language.code as keyof typeof languages]?.[
                languageIndex[language]
              ] ?? t("uncertainLanguage");
            current.result = [
              t(result.mode),
              line(
                t("matched"),
                result.matches
                  .map(
                    (item) =>
                      t(item.category) +
                      " · " +
                      actionLabel(language, item.action) +
                      (item.confidence
                        ? " · " + Math.round(item.confidence * 100) + "%"
                        : ""),
                  )
                  .join("\n") || t("noMatch"),
              ),
              line(
                t("proposed"),
                result.action ? actionLabel(language, result.action) : "—",
              ),
              line(
                t("effective"),
                result.effectiveAction
                  ? actionLabel(language, result.effectiveAction)
                  : "—",
              ),
              line(
                t("language"),
                detected +
                  " · " +
                  Math.round(result.language.confidence * 100) +
                  "%",
              ),
              ...(result.escalationThreshold
                ? [line(t("escalationThreshold"), result.escalationThreshold)]
                : []),
              ...(result.exemptions.length
                ? [line(t("exemptions"), result.exemptions.join(", "))]
                : []),
              line(t("normalized"), "\n" + code(result.text.slice(0, 500))),
            ].join("\n");
          } else if (form === "logs") {
            const request = z
              .strictObject({
                category: z.enum(autoLogCategories),
                channel: z.union([id, z.literal("")]),
              })
              .parse(value);
            await service.setLog(
              guild,
              principal,
              request.category,
              request.channel,
            );
          } else if (form === "delegate") {
            const request = z
              .strictObject({
                role: id,
                capability: z.string().max(40),
                allow: z.boolean(),
              })
              .parse(value);
            await service.delegate(
              guild,
              principal,
              request.role,
              request.capability,
              request.allow,
            );
          } else requireCondition(false, "invalid");
        }
      } else if (input.isButton()) {
        if (route === "auto-export") {
          await service.authorize(guild, principal, "automod.words");
          await input.followUp({
            flags: MessageFlags.Ephemeral,
            files: [
              {
                attachment: Buffer.from(JSON.stringify(policy.words, null, 2)),
                name: "automod-dictionary.json",
              },
            ],
          });
        } else if (route === "auto-starter") {
          await service.authorize(guild, principal, "automod.punishment");
          current.starterDraft = true;
        } else {
          await service.authorize(guild, principal, "automod.mode");
          if (route === "auto-active")
            current.confirmation = { revision, until: Date.now() + 60_000 };
          else if (route === "auto-confirm") {
            requireCondition(
              current.confirmation && current.confirmation.until >= Date.now(),
              "confirmationInvalid",
            );
            await save("mode", "active", current.confirmation.revision, true);
            delete current.confirmation;
          } else if (route === "auto-monitor") await save("mode", modes[1]);
          else if (route === "auto-disable") await save("mode", modes[0]);
          else requireCondition(false, "invalid");
        }
      }
      return "render";
    },
  };
}

const autoLogLabels = (language: Language) =>
  autoLogCategories
    .map((key) => key + " · " + categoryLabel(language, key))
    .join("\n");
