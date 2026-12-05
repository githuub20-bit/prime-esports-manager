import { readStudioImage } from "./media.js";
import { randomUUID } from "node:crypto";
import {
  channelMention,
  moveItem,
  panelEntries,
  panelLink,
  panelStarter,
  parsePanelEntry,
} from "./studio.js";
import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ChannelSelectMenuBuilder,
  ChannelType,
  LabelBuilder,
  FileUploadBuilder,
  ModalBuilder,
  StringSelectMenuBuilder,
  RoleSelectMenuBuilder,
  UserSelectMenuBuilder,
  TextInputBuilder,
  TextInputStyle,
  type ButtonInteraction,
  type ChannelSelectMenuInteraction,
  type Guild,
  type ModalSubmitInteraction,
  type RoleSelectMenuInteraction,
  type StringSelectMenuInteraction,
} from "discord.js";
import {
  announcementPayload,
  presets,
  validateDraft,
  validateDraftShape,
  type AnnouncementDraft,
} from "./draft.js";
import {
  announcementCopy,
  defaultTemplateNames,
  templateStarter,
} from "./copy.js";
import {
  createAnnouncements,
  announcementStorageIssue,
  historyPageSize,
  type Publication,
} from "./service.js";
import {
  destinationChannelTypes,
  requireCondition,
} from "../management/discord.js";
import {
  announcementCapabilities,
  type Capability,
} from "../management/policy.js";
import type { Language } from "../localization.js";
import { languageIndex, t } from "../localization/suite.js";
import { entityName } from "../discord/entities.js";
import { customId, type PanelSession } from "../panel/session.js";

type CopyKey = Parameters<typeof announcementCopy>[1];
type Input =
  | ButtonInteraction
  | StringSelectMenuInteraction
  | ModalSubmitInteraction
  | ChannelSelectMenuInteraction
  | RoleSelectMenuInteraction;
type Section =
  | "send"
  | "embed"
  | "panels"
  | "edit"
  | "delete"
  | "history"
  | "templates"
  | "settings";
type Form =
  | "content"
  | "upload"
  | "hex"
  | "entry-add"
  | "entry-edit"
  | "body"
  | "media"
  | "footer"
  | "field"
  | "link"
  | "find"
  | "filter"
  | "log"
  | "save"
  | "duplicate";
type Option = { label: string; value: string; default?: boolean };
export class AnnouncementPanelError extends Error {
  constructor(readonly copyKey: CopyKey) {
    super(copyKey);
  }
}

export function opensAnnouncementForm(action: string) {
  return /^ann-open-(content|body|media|upload|footer|field|link|hex|entry-add|entry-edit|find|filter|log|save|duplicate|field-edit|link-edit)$/.test(
    action,
  );
}
const sections: Record<Section, Capability> = {
  send: "announcement.publish",
  embed: "announcement.embed",
  panels: "announcement.embed",
  edit: "announcement.edit",
  delete: "announcement.delete",
  history: "announcement.history",
  templates: "announcement.templates",
  settings: "announcement.settings",
};
const statuses = [
  "pending",
  "editing",
  "deleting",
  "published",
  "deleted",
  "missing",
  "failed",
  "uncertain",
];
const statusLabels: Record<string, CopyKey> = {
  pending: "statusPending",
  editing: "statusPending",
  deleting: "statusPending",
  published: "statusPublished",
  deleted: "statusDeleted",
  missing: "statusMissing",
  failed: "statusFailed",
  uncertain: "statusUncertain",
};
const messageLink = (
  row: Pick<Publication, "guildId" | "channelId" | "messageId">,
) =>
  "https://discord.com/channels/" +
  [row.guildId, row.channelId, row.messageId].join("/");
export interface AnnouncementSession {
  section?: Section;
  draft?: AnnouncementDraft;
  channelId?: string;
  existing?: Publication;
  preview?: string;
  publishAttempt?: { fingerprint: string; key: string };
  templateId?: string;
  templateName?: string;
  settingsView?: "channels" | "roles";
  pendingChannels?: string[];
  staffRole?: string;
  staffCapability?: (typeof announcementCapabilities)[number];
  choosingChannel?: boolean;
  editor?: "field" | "link" | "colors" | "footer" | "entries";
  selected?: number;
  entry?: number;
  detail?: Publication;
  mass?: boolean;
  page: number;
  filters: {
    channel?: string;
    actor?: string;
    status?: string;
    type?: AnnouncementDraft["type"];
  };
}
function stateFor(session: PanelSession) {
  return (session.announcement ??= { page: 0, filters: {} });
}

const isComposer = (section: Section) =>
  ["send", "embed", "panels"].includes(section);
const directoryTypes = [
  ...destinationChannelTypes,
  ChannelType.GuildForum,
  ChannelType.GuildVoice,
  ChannelType.GuildStageVoice,
  ChannelType.GuildMedia,
];
const formLabel = (form: Form): CopyKey =>
  form === "entry-add"
    ? "entryAdd"
    : form === "entry-edit"
      ? "entryEdit"
      : form;
const colors = [
  "purple",
  "green",
  "blue",
  "gold",
  "orange",
  "red",
  "gray",
  "white",
  "black",
] as const;

export function announcementPanel(
  service: ReturnType<typeof createAnnouncements>,
) {
  async function render(
    guild: Guild,
    session: PanelSession,
    language: Language,
    allowed: (capability: Capability) => boolean,
    base: Awaited<
      ReturnType<typeof import("../panel/presentation.js").panelLayout>
    >,
  ) {
    const a = stateFor(session);
    const l = (key: CopyKey) => announcementCopy(language, key);
    const allowedSection =
      a.section && allowed(sections[a.section]) ? a.section : undefined;
    const components = base.components;
    components.length = 0;
    const layout = { ...base, attachments: [] };
    const buttons = (...buttons: ButtonBuilder[]) =>
      components.push(
        new ActionRowBuilder<ButtonBuilder>().addComponents(buttons),
      );
    const button = (id: string, key: CopyKey, style = ButtonStyle.Secondary) =>
      new ButtonBuilder()
        .setCustomId(customId(session, "ann-" + id))
        .setLabel(l(key))
        .setStyle(style);
    const select = (id: string, options: Option[], placeholder?: string) => {
      const menu = new StringSelectMenuBuilder().setCustomId(
        customId(session, "ann-" + id),
      );
      if (placeholder) menu.setPlaceholder(placeholder);
      if (options.length)
        components.push(
          new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(
            menu.addOptions(options),
          ),
        );
    };
    const options = (keys: CopyKey[]) =>
      keys.map((key) => ({ label: l(key), value: key }));
    const embed = base.embeds[0]!;
    const withPreview = () => {
      if (!draft) return layout;
      if (!validateDraft(draft)) {
        return { ...base, content: draft.content || null, attachments: [] };
      }
      const payload = announcementPayload(draft);
      components.push(...payload.components);
      const draftLength = payload.embeds.reduce(
        (sum, item) => sum + item.length,
        0,
      );
      return {
        ...base,
        content: payload.content || null,
        embeds:
          draftLength + embed.length <= 6000
            ? [...payload.embeds, embed]
            : payload.embeds,
        allowedMentions: payload.allowedMentions,
        files: payload.files ?? [],
        attachments: [],
      };
    };
    const draft = a.draft;
    buttons(
      button("home", "studio"),
      new ButtonBuilder()
        .setCustomId(customId(session, "back"))
        .setLabel(t(language, "back"))
        .setStyle(ButtonStyle.Secondary),
      new ButtonBuilder()
        .setCustomId(customId(session, "close"))
        .setLabel(t(language, "close"))
        .setStyle(ButtonStyle.Secondary),
    );
    if (!allowedSection) {
      const actions = (Object.keys(sections) as Section[])
        .filter((key) => allowed(sections[key]))
        .map((key) =>
          button(
            "go-" + key,
            key,
            key === "send" || key === "embed"
              ? ButtonStyle.Primary
              : ButtonStyle.Secondary,
          ),
        );
      const icons = ["📝", "🎨", "📌", "✏️", "🗑️", "📋", "📚", "⚙️"];
      const visible = Object.keys(sections).filter((key) =>
        allowed(sections[key as Section]),
      );
      actions.forEach((item, i) =>
        item.setEmoji(icons[Object.keys(sections).indexOf(visible[i]!)]!),
      );
      if (actions.length) buttons(...actions.slice(0, 4));
      if (actions.length > 4) buttons(...actions.slice(4));
      embed.setDescription(l("intro"));
      return layout;
    }
    embed.setTitle(l("title") + " · " + l(allowedSection));
    if (
      a.preview &&
      allowedSection &&
      (allowedSection === "delete" || (draft && validateDraft(draft)))
    ) {
      if (allowedSection === "delete") embed.setDescription(l("confirmDelete"));
      const deleting = allowedSection === "delete";
      if (!deleting) {
        embed.setTitle(l("publishing"));
        embed.setDescription(
          [
            l(draft?.type === "text" ? "messageType" : "embedType"),
            "<#" + a.channelId + ">",
            "<@" + session.owner + ">",
            l(a.mass ? "mentionsOn" : "mentionsOff"),
          ].join(" · "),
        );
      }
      const controls = [
        button(
          "confirm",
          isComposer(allowedSection) ? "publish" : "confirm",
          deleting ? ButtonStyle.Danger : ButtonStyle.Success,
        ),
        button(
          deleting ? "cancel" : "continue",
          deleting ? "cancel" : "continueEditing",
        ),
      ];
      if (isComposer(allowedSection))
        controls.push(button("change-channel", "changeChannel"));
      if (!deleting) controls.push(button("discard", "cancel"));
      if (
        !deleting &&
        !a.mass &&
        allowed("announcement.mentions") &&
        /@everyone|@here|<@&\d+>/.test(draft!.content)
      )
        controls.push(button("mass", "mass", ButtonStyle.Danger));
      if (!deleting && draft) {
        const payload = announcementPayload(draft);
        const used = payload.embeds.reduce((sum, item) => sum + item.length, 0);
        if (used + embed.length > 6000) {
          const channelName =
            guild.channels.cache?.get(a.channelId!)?.name ?? a.channelId!;
          const staff =
            guild.members.cache?.get(session.owner)?.displayName ??
            session.owner;
          select(
            "summary",
            [
              {
                label: l(draft.type === "text" ? "messageType" : "embedType"),
                value: "type",
              },
            ],
            (
              "#" +
              channelName +
              " · " +
              staff +
              " · " +
              l(a.mass ? "mentionsOn" : "mentionsOff")
            ).slice(0, 150),
          );
          const row = components.at(-1)!;
          const menu = row.components[0];
          if (menu instanceof StringSelectMenuBuilder) menu.setDisabled(true);
        }
      }
      if (deleting && a.existing?.messageId)
        controls.push(
          new ButtonBuilder()
            .setStyle(ButtonStyle.Link)
            .setLabel(l("open"))
            .setURL(messageLink(a.existing)),
        );
      buttons(...controls);
      return deleting ? layout : withPreview();
    }
    embed.setDescription(l("draft"));
    const forms: Form[] = [];
    const composerControls: ButtonBuilder[] = [];
    const shortcuts: Option[] = [];
    if (allowedSection === "panels" && !a.draft?.panelKind) {
      buttons(
        button("panel-links", "linksPanel", ButtonStyle.Primary),
        button("panel-directory", "directoryPanel", ButtonStyle.Primary),
      );
      buttons(
        button("go-edit", "edit").setDisabled(!allowed("announcement.edit")),
      );
      return layout;
    }
    if (
      draft?.type === "embed" &&
      a.editor &&
      (isComposer(allowedSection) ||
        allowedSection === "edit" ||
        allowedSection === "templates")
    ) {
      if (a.editor === "colors") {
        select(
          "color",
          [
            ...colors.map((key) => ({
              label: l(key),
              value: key,
              default: draft.color === presets[key],
            })),
            ...options(["noColor"]),
          ],
          l("colors"),
        );
        buttons(
          button("open-hex", "hex"),
          button("editor-back", "continueEditing"),
        );
      } else if (a.editor === "entries") {
        const field =
          a.selected === undefined ? undefined : draft.fields?.[a.selected];
        const items = field ? panelEntries(field.value) : [];
        const index = a.entry;
        select(
          "entry",
          items.slice(0, 25).map((label, i) => ({
            label: label.replace(/^• /, "").slice(0, 100),
            value: String(i),
            default: index === i,
          })),
          l("chooseEntry"),
        );
        buttons(
          button("open-entry-add", "entryAdd").setDisabled(items.length >= 25),
          button("entries-back", "field"),
        );
        if (index !== undefined)
          buttons(
            button("open-entry-edit", "entryEdit"),
            button("entry-remove", "removeItem", ButtonStyle.Danger),
            button("entry-up", "upItem").setDisabled(index === 0),
            button("entry-down", "downItem").setDisabled(
              index >= items.length - 1 || index >= 24,
            ),
          );
      } else if (a.editor === "footer") {
        buttons(
          button("open-footer", "footer"),
          button("footer-clear", "removeFooter"),
          button("time", draft.timestamp ? "hideTime" : "showTime"),
          button("brand", "branding"),
          button("editor-back", "continueEditing"),
        );
      } else {
        const field = a.editor === "field";
        const items = field
          ? (draft.fields ?? []).map((item) => item.name)
          : (draft.links ?? []).map((item) => item.label);
        const index = a.selected;
        select(
          "item",
          items.map((label, i) => ({
            label: label.slice(0, 100),
            value: String(i),
            default: index === i,
          })),
          l(field ? "field" : "link"),
        );
        const controls = [
          button(
            "open-" + a.editor,
            field ? "addField" : "addLink",
          ).setDisabled(items.length >= (field ? 25 : 5)),
          button("editor-back", "continueEditing"),
        ];
        if (index !== undefined) {
          controls.unshift(
            button(
              "open-" + a.editor + "-edit",
              field ? "editField" : "editLink",
            ),
            button("item-remove", "removeItem", ButtonStyle.Danger),
          );
          const moves = [
            button("item-up", "upItem").setDisabled(index === 0),
            button("item-down", "downItem").setDisabled(
              index === items.length - 1,
            ),
          ];
          if (field)
            moves.push(
              button(
                "item-layout",
                draft.fields?.[index]?.inline ? "full" : "side",
              ),
            );
          if (field && draft.panelKind)
            moves.push(button("entries", "entries"));
          buttons(...moves);
        }
        buttons(...controls);
      }
      return withPreview();
    }
    if (allowedSection === "history" && a.detail) {
      const row = a.detail;
      embed.setTitle(l("historyDetails"));
      embed.setDescription(
        [
          "<#" + row.channelId + ">",
          "<@" + row.actorId + ">",
          l(row.draft.type === "embed" ? "embedType" : "messageType"),
          l(statusLabels[row.status] ?? "statusUncertain"),
          "<t:" +
            Math.floor((row.publishedAt ?? row.createdAt).getTime() / 1000) +
            ":f>",
        ].join(" · "),
      );
      const controls = [button("history-back", "backHistory")];
      if (row.messageId && row.status === "published") {
        controls.push(
          new ButtonBuilder()
            .setStyle(ButtonStyle.Link)
            .setLabel(l("open"))
            .setURL(messageLink(row)),
        );
        if (allowed("announcement.edit"))
          controls.push(button("detail-edit", "edit"));
        if (allowed("announcement.delete"))
          controls.push(button("detail-delete", "delete", ButtonStyle.Danger));
      }
      if (
        allowed(
          row.draft.type === "embed"
            ? "announcement.embed"
            : "announcement.publish",
        )
      )
        controls.push(button("duplicate-draft", "duplicateDraft"));
      buttons(...controls);
      return withPreview();
    }
    if (allowedSection === "history") {
      const rows = await service.history(
        guild,
        session.owner,
        a.filters,
        a.page,
      );
      embed.setDescription(
        rows
          .slice(0, historyPageSize)
          .map((row) => {
            const open =
              row.status === "published" && row.messageId
                ? " · [" + l("open") + "](" + messageLink(row) + ")"
                : "";
            return (
              "<#" +
              row.channelId +
              "> · <@" +
              row.actorId +
              "> · " +
              l(row.draft.type === "embed" ? "embedType" : "messageType") +
              " · " +
              l(statusLabels[row.status] ?? "statusUncertain") +
              " · <t:" +
              Math.floor((row.publishedAt ?? row.createdAt).getTime() / 1000) +
              ":f>" +
              (row.messageId ? " · `" + row.messageId + "`" : "") +
              open +
              (row.editedAt
                ? "\n" +
                  l("edited") +
                  " · <t:" +
                  Math.floor(row.editedAt.getTime() / 1000) +
                  ":f> · <@" +
                  row.editorId +
                  ">"
                : "") +
              (row.deletedAt
                ? "\n" +
                  l("deleted") +
                  " · <t:" +
                  Math.floor(row.deletedAt.getTime() / 1000) +
                  ":f> · <@" +
                  row.deleterId +
                  ">"
                : "")
            );
          })
          .join("\n\n") || l("noRows"),
      );
      forms.push("filter");
      select("history", [
        ...(a.page > 0
          ? [{ label: "‹ " + t(language, "back"), value: "prev" }]
          : []),
        ...(rows.length > historyPageSize
          ? [{ label: "›", value: "next" }]
          : []),
        ...rows.slice(0, historyPageSize).map((row) => ({
          label: entityName(
            row.draft.title ||
              row.draft.content.trim().split("\n")[0] ||
              l(statusLabels[row.status] ?? "statusUncertain"),
          ).slice(0, 100),
          value: row.id,
        })),
      ]);
    } else if (allowedSection === "settings") {
      try {
        const channels = await service.channels(guild.id);
        embed.setDescription(
          channels.map((id) => "<#" + id + ">").join(" · ") || l("noChannels"),
        );
        if (a.settingsView === "channels") {
          const selected = a.pendingChannels ?? channels;
          embed.setDescription(
            l("selectChannels") +
              "\n" +
              selected.map((id) => "<#" + id + ">").join(" · "),
          );
          const menu = new ChannelSelectMenuBuilder()
            .setCustomId(customId(session, "ann-settings-channel"))
            .setPlaceholder(l("channels"))
            .setMinValues(0)
            .setMaxValues(25)
            .addChannelTypes(...destinationChannelTypes);
          // A removed channel must not make the entire settings response invalid.
          const existing = await guild.channels.fetch();
          menu.setDefaultChannels(selected.filter((id) => existing.has(id)));
          components.push(
            new ActionRowBuilder<ChannelSelectMenuBuilder>().addComponents(
              menu,
            ),
          );
          const controls = [button("clear-channels", "clearChannels")];
          if (a.pendingChannels)
            controls.unshift(
              button("save-channels", "saveChannels", ButtonStyle.Success),
            );
          buttons(...controls);
        } else if (a.settingsView === "roles" && allowed("configure")) {
          const role = new RoleSelectMenuBuilder()
            .setCustomId(customId(session, "ann-role"))
            .setPlaceholder(l("pickRole"));
          if (a.staffRole && guild.roles.cache.has(a.staffRole))
            role.setDefaultRoles(a.staffRole);
          components.push(
            new ActionRowBuilder<RoleSelectMenuBuilder>().addComponents(role),
          );
          if (a.staffRole) {
            const policies = await service.staffPermissions(
              guild,
              session.owner,
              a.staffRole,
            );
            const choices = new Map<string, string>(
              Object.entries(sections)
                .filter(([key]) => key !== "panels")
                .map(([key, cap]) => [cap, l(key as Section)]),
            );
            choices.set("announcement.mentions", l("mass"));
            embed.setDescription(
              announcementCapabilities
                .map((cap) => {
                  const policy = policies.find(
                    (item) => item.capability === cap,
                  );
                  return (
                    "**" +
                    choices.get(cap) +
                    "** · " +
                    l(
                      policy
                        ? policy.allowed
                          ? "allow"
                          : "deny"
                        : "inherited",
                    )
                  );
                })
                .join("\n"),
            );
            select(
              "capability",
              announcementCapabilities.map((cap) => ({
                label: choices.get(cap)!,
                value: cap,
                default: a.staffCapability === cap,
              })),
              l("pickCapability"),
            );
            if (a.staffCapability)
              buttons(
                button("allow", "allow", ButtonStyle.Success),
                button("deny", "deny", ButtonStyle.Danger),
              );
          } else embed.setDescription(l("pickRole"));
        } else {
          const logChannel = await service.logChannel(guild.id);
          embed.addFields({
            name: l("log"),
            value: logChannel ? "<#" + logChannel + ">" : l("unset"),
          });
          const settings = [
            button("channels", "channels", ButtonStyle.Primary),
            button("open-log", "log"),
          ];
          if (allowed("configure")) settings.push(button("roles", "roles"));
          buttons(...settings);
        }
      } catch (error) {
        const issue = announcementStorageIssue(error);
        if (!issue) throw error;
        embed.setDescription(l(issue));
      }
    } else if (allowedSection === "templates") {
      if (!draft) {
        const rows = await service.templates(guild.id, a.page);
        select(
          "template-built-in",
          [
            ...options(["newTemplate"]),
            ...defaultTemplateNames.map((names, i) => ({
              label: names[languageIndex[language]],
              value: "default-" + i,
            })),
          ],
          l("builtIn"),
        );
        select(
          "template-custom",
          rows.map((row) => ({ label: row.name, value: row.id })),
          l("customTemplates"),
        );
        if (a.page > 0) shortcuts.push({ label: l("previous"), value: "prev" });
        if (rows.length === 14)
          shortcuts.push({ label: l("next"), value: "next" });
      } else {
        forms.push("save", "duplicate", "content", "media");
        if (draft.type === "embed") forms.push("body");
        if (a.templateName) embed.setDescription(entityName(a.templateName));
        if (a.templateId)
          composerControls.push(button("template-remove", "removeTemplate"));
        composerControls.push(button("template-list", "templates"));
        if (
          allowed(
            draft.type === "embed"
              ? "announcement.embed"
              : "announcement.publish",
          )
        )
          composerControls.push(
            button("template-use", "useTemplate", ButtonStyle.Primary),
          );
      }
    } else if (
      allowedSection === "delete" ||
      (allowedSection === "edit" && !a.existing)
    ) {
      forms.push("find");
    } else if (allowedSection && draft) {
      const canCompose =
        allowedSection === "edit" || (!!a.channelId && !a.choosingChannel);
      if (canCompose) {
        if (draft.type === "embed") forms.push("body");
        forms.push("content", "media");
      }
      if (a.channelId)
        embed.setDescription("<#" + a.channelId + ">\n" + l("draft"));
      if (allowedSection !== "edit" && !canCompose) {
        embed.setDescription(l("pickChannel"));
        try {
          const { configured, available } = await service.destinations(
            guild,
            session.owner,
          );
          select(
            "channel",
            available.map(({ id, name }) => ({
              label: "#" + name.slice(0, 99),
              value: id,
              default: id === a.channelId,
            })),
            l("channel"),
          );
          if (!available.length) {
            embed.setDescription(
              l(configured.length ? "noAccessibleChannels" : "noChannels"),
            );
            if (allowed(sections.settings))
              buttons(button("settings", "settings"));
          }
        } catch (error) {
          const issue = announcementStorageIssue(error);
          if (!issue) throw error;
          embed.setDescription(l(issue));
          if (allowed(sections.settings))
            buttons(button("settings", "settings"));
        }
      }
      if (canCompose) {
        composerControls.push(
          button("preview", "preview", ButtonStyle.Primary),
          button("discard", "discard"),
        );
        if (allowedSection === "edit")
          composerControls.push(button("open-find", "find"));
        else composerControls.push(button("change-channel", "changeChannel"));
      }
    }
    const formButtons = forms.map((form) =>
      button(
        "open-" + form,
        draft?.type === "text" && form === "content"
          ? "write"
          : draft?.type === "text" && form === "media"
            ? "imageOnly"
            : formLabel(form),
        form === "body" || (form === "content" && draft?.type === "text")
          ? ButtonStyle.Primary
          : ButtonStyle.Secondary,
      ),
    );
    for (const shortcut of shortcuts)
      formButtons.push(
        button(
          "template-" + shortcut.value,
          shortcut.value === "remove"
            ? "removeTemplate"
            : shortcut.value === "prev"
              ? "previous"
              : "next",
        ),
      );
    if (forms.includes("media")) {
      if (draft?.type === "text") forms.push("upload");
      else composerControls.push(button("open-upload", "upload"));
      if ((draft?.image || draft?.uploadedImage) && composerControls.length < 5)
        composerControls.push(button("image-clear", "clearImage"));
    }
    if (forms.includes("body")) {
      const tools = [
        button("editor-colors", "colors"),
        button("editor-footer", "footerMenu"),
        button("editor-field", "field"),
        button("editor-link", "link"),
      ];
      if (
        allowedSection === "edit" &&
        allowed(
          draft?.type === "embed"
            ? "announcement.embed"
            : "announcement.publish",
        )
      )
        tools.push(button("duplicate-draft", "duplicateDraft"));
      buttons(...tools);
    } else if (
      allowedSection === "edit" &&
      draft &&
      allowed("announcement.publish")
    )
      composerControls.push(button("duplicate-draft", "duplicateDraft"));
    for (let i = 0; i < formButtons.length; i += 5)
      buttons(...formButtons.slice(i, i + 5));
    if (composerControls.length) buttons(...composerControls);
    return draft &&
      (forms.includes("content") || allowedSection === "templates")
      ? withPreview()
      : { ...base, attachments: [] };
  }

  async function handle(
    interaction: Input,
    guild: Guild,
    session: PanelSession,
    language: Language,
    allowed: (capability: Capability) => boolean,
    action: string,
    token: string | undefined,
  ) {
    const a = stateFor(session);
    const l = (key: CopyKey) => announcementCopy(language, key);
    const chosen = interaction.isAnySelectMenu()
      ? interaction.values[0]
      : undefined;
    const draft = a.draft;
    if (action === "ann-home" && interaction.isButton()) {
      delete a.section;
      delete a.preview;
      delete a.editor;
      delete a.selected;
      delete a.mass;
      delete a.detail;
    } else if (
      interaction.isButton() &&
      (action.startsWith("ann-go-") || action === "ann-settings")
    ) {
      const next = (
        action === "ann-settings" ? "settings" : action.slice(7)
      ) as Section;
      requireCondition(
        Object.hasOwn(sections, next) && allowed(sections[next]),
      );
      delete a.editor;
      delete a.selected;
      delete a.mass;
      if (next === "panels") {
        delete a.draft;
        delete a.existing;
        delete a.channelId;
      } else if (isComposer(next)) {
        if (a.existing) delete a.channelId;
        if (
          a.existing ||
          a.draft?.type !== (next === "send" ? "text" : "embed")
        ) {
          a.draft = { type: next === "send" ? "text" : "embed", content: "" };
          delete a.templateId;
          delete a.templateName;
        }
        delete a.existing;
      } else if (next === "edit" || next === "delete") {
        delete a.existing;
      }
      if (next === "templates") {
        delete a.draft;
        delete a.templateId;
        delete a.templateName;
      }
      delete a.detail;
      a.section = next;
      a.page = 0;
      delete a.preview;
      delete a.settingsView;
      delete a.pendingChannels;
    } else {
      const section = a.section;
      requireCondition(section && allowed(sections[section]));
      if (
        interaction.isButton() &&
        (action === "ann-panel-links" || action === "ann-panel-directory")
      ) {
        requireCondition(section === "panels");
        a.draft = panelStarter(
          action === "ann-panel-links" ? "links" : "directory",
        );
        delete a.channelId;
      } else if (
        interaction.isButton() &&
        (action === "ann-template-use" || action === "ann-duplicate-draft")
      ) {
        const source = section === "history" ? a.detail?.draft : draft;
        requireCondition(
          source &&
            (section === "templates" ||
              section === "edit" ||
              section === "history"),
        );
        const target = source.type === "embed" ? "embed" : "send";
        requireCondition(allowed(sections[target]));
        a.section = target;
        a.draft = structuredClone(source);
        delete a.detail;
        delete a.existing;
        delete a.channelId;
        delete a.preview;
        delete a.publishAttempt;
      } else if (interaction.isButton() && action === "ann-template-list") {
        requireCondition(section === "templates");
        delete a.draft;
        delete a.templateId;
        delete a.templateName;
      } else if (action.startsWith("ann-editor-") && interaction.isButton()) {
        const editor = action.slice(11);
        requireCondition(
          draft?.type === "embed" &&
            (isComposer(section) ||
              section === "edit" ||
              section === "templates"),
        );
        delete a.selected;
        if (editor === "back") delete a.editor;
        else {
          requireCondition(
            editor === "field" ||
              editor === "link" ||
              editor === "footer" ||
              editor === "colors",
            "invalid",
          );
          a.editor = editor;
        }
      } else if (action === "ann-image-clear" && interaction.isButton()) {
        requireCondition(draft && validForm("media", section, draft));
        delete draft.image;
        delete draft.uploadedImage;
      } else if (action === "ann-color" && interaction.isStringSelectMenu()) {
        requireCondition(
          draft?.type === "embed" && a.editor === "colors" && chosen,
          "invalid",
        );
        if (chosen === "noColor") delete draft.color;
        else {
          requireCondition(Object.hasOwn(presets, chosen), "invalid");
          draft.color = presets[chosen];
        }
      } else if (action === "ann-item" && interaction.isStringSelectMenu()) {
        const count =
          a.editor === "field" ? draft?.fields?.length : draft?.links?.length;
        requireCondition(
          count && chosen && /^\d{1,2}$/.test(chosen) && Number(chosen) < count,
          "invalid",
        );
        a.selected = Number(chosen);
      } else if (action.startsWith("ann-item-") && interaction.isButton()) {
        const items = a.editor === "field" ? draft?.fields : draft?.links;
        const index = a.selected;
        requireCondition(
          items && index !== undefined && items[index],
          "invalid",
        );
        if (action === "ann-item-remove") {
          items.splice(index, 1);
          delete a.selected;
        } else if (
          action === "ann-item-layout" &&
          a.editor === "field" &&
          draft?.fields?.[index]
        ) {
          draft.fields[index].inline = !draft.fields[index].inline;
        } else {
          requireCondition(
            action === "ann-item-up" || action === "ann-item-down",
            "invalid",
          );
          const target = index + (action === "ann-item-up" ? -1 : 1);
          requireCondition(items[target], "invalid");
          moveItem<(typeof items)[number]>(items, index, target);
          a.selected = target;
        }
      } else if (
        ["ann-entries", "ann-entries-back"].includes(action) &&
        interaction.isButton()
      ) {
        requireCondition(
          draft?.panelKind &&
            a.selected !== undefined &&
            draft.fields?.[a.selected],
          "invalid",
        );
        a.editor = action === "ann-entries" ? "entries" : "field";
        delete a.entry;
      } else if (action === "ann-entry" && interaction.isStringSelectMenu()) {
        const field =
          a.selected === undefined ? undefined : draft?.fields?.[a.selected];
        requireCondition(
          a.editor === "entries" &&
            field &&
            chosen &&
            /^\d{1,2}$/.test(chosen) &&
            Number(chosen) < Math.min(25, panelEntries(field.value).length),
          "invalid",
        );
        a.entry = Number(chosen);
      } else if (
        ["ann-entry-remove", "ann-entry-up", "ann-entry-down"].includes(
          action,
        ) &&
        interaction.isButton()
      ) {
        const field =
          a.selected === undefined ? undefined : draft?.fields?.[a.selected];
        const index = a.entry;
        requireCondition(
          a.editor === "entries" && field && index !== undefined,
          "invalid",
        );
        const items = panelEntries(field.value);
        requireCondition(items[index], "invalid");
        if (action === "ann-entry-remove") {
          items.splice(index, 1);
          delete a.entry;
        } else {
          const target = index + (action === "ann-entry-up" ? -1 : 1);
          requireCondition(items[target] && target < 25, "invalid");
          moveItem(items, index, target);
          a.entry = target;
        }
        field.value = items.join("\n") || "—";
      } else if (
        ["ann-footer-clear", "ann-time", "ann-brand"].includes(action) &&
        interaction.isButton()
      ) {
        requireCondition(
          draft?.type === "embed" && a.editor === "footer",
          "invalid",
        );
        const next = structuredClone(draft);
        if (action === "ann-time") next.timestamp = !next.timestamp;
        else if (action === "ann-brand") next.footer = "Prime Tanki eSports";
        else {
          delete next.footer;
          delete next.footerIcon;
        }
        requireCondition(validateDraftShape(next), "invalid");
        a.draft = next;
      } else if (
        action === "ann-channel" &&
        chosen &&
        interaction.isStringSelectMenu()
      ) {
        requireCondition(isComposer(section));
        await service.selectDestination(guild, session.owner, chosen);
        a.channelId = chosen;
        delete a.choosingChannel;
      } else if (action === "ann-change-channel" && interaction.isButton()) {
        requireCondition(isComposer(section));
        a.choosingChannel = true;
        delete a.preview;
        delete a.mass;
      } else if (
        section === "settings" &&
        action === "ann-channels" &&
        interaction.isButton()
      ) {
        a.settingsView = "channels";
        delete a.pendingChannels;
      } else if (
        section === "settings" &&
        a.settingsView === "channels" &&
        action === "ann-settings-channel" &&
        interaction.isChannelSelectMenu()
      ) {
        a.pendingChannels = [...interaction.values];
      } else if (
        section === "settings" &&
        a.settingsView === "channels" &&
        action === "ann-clear-channels" &&
        interaction.isButton()
      ) {
        a.pendingChannels = [];
      } else if (
        section === "settings" &&
        a.settingsView === "channels" &&
        action === "ann-save-channels" &&
        interaction.isButton()
      ) {
        requireCondition(a.pendingChannels, "invalid");
        await service.setChannels(guild, session.owner, a.pendingChannels);
        delete a.pendingChannels;
        delete a.settingsView;
      } else if (
        section === "settings" &&
        action === "ann-roles" &&
        interaction.isButton()
      ) {
        requireCondition(allowed("configure"));
        a.settingsView = "roles";
      } else if (
        section === "settings" &&
        a.settingsView === "roles" &&
        action === "ann-role" &&
        interaction.isRoleSelectMenu() &&
        chosen
      ) {
        requireCondition(
          allowed("configure") &&
            chosen !== guild.id &&
            !interaction.roles.get(chosen)?.managed,
          "invalid",
        );
        a.staffRole = chosen;
        delete a.staffCapability;
      } else if (
        section === "settings" &&
        a.settingsView === "roles" &&
        action === "ann-capability" &&
        interaction.isStringSelectMenu()
      ) {
        requireCondition(allowed("configure") && a.staffRole);
        const capability = announcementCapabilities.find(
          (cap) => cap === chosen,
        );
        requireCondition(capability, "invalid");
        a.staffCapability = capability;
      } else if (
        section === "settings" &&
        a.settingsView === "roles" &&
        (action === "ann-allow" || action === "ann-deny") &&
        interaction.isButton()
      ) {
        requireCondition(
          allowed("configure") && a.staffRole && a.staffCapability,
        );
        await service.setStaffPermission(
          guild,
          session.owner,
          a.staffRole,
          a.staffCapability,
          action === "ann-allow",
        );
      } else if (
        ["ann-template-built-in", "ann-template-custom"].includes(action) &&
        chosen &&
        interaction.isStringSelectMenu()
      ) {
        requireCondition(section === "templates");
        if (chosen === "newTemplate") {
          a.draft = { type: "embed", content: "" };
          delete a.templateId;
          delete a.templateName;
          return "update";
        }
        const starter = /^default-\d{1,2}$/.test(chosen)
          ? templateStarter(Number(chosen.slice(8)), language)
          : undefined;
        const row = starter
          ? undefined
          : await service.template(guild, session.owner, chosen);
        requireCondition(row || starter, "missing");
        a.draft = row
          ? structuredClone(row.draft)
          : starter!.panelKind
            ? panelStarter(starter!.panelKind)
            : {
                type: "embed",
                content: "",
                title: starter!.name,
                color: presets[starter!.color],
                fields: starter!.fields,
              };
        if (row) a.templateId = row.id;
        else delete a.templateId;
        a.templateName = row?.name ?? starter!.name;
      } else if (action === "ann-history" && chosen) {
        requireCondition(section === "history");
        if (chosen === "prev" || chosen === "next")
          a.page = Math.max(
            0,
            Math.min(10000, a.page + (chosen === "prev" ? -1 : 1)),
          );
        else {
          a.detail = await service.historyDetail(guild, session.owner, chosen);
          a.draft = structuredClone(a.detail.draft);
        }
      } else if (action === "ann-history-back" && interaction.isButton()) {
        requireCondition(section === "history");
        delete a.detail;
        delete a.draft;
      } else if (
        ["ann-detail-edit", "ann-detail-delete"].includes(action) &&
        interaction.isButton()
      ) {
        requireCondition(section === "history" && a.detail?.messageId);
        const target = action === "ann-detail-edit" ? "edit" : "delete";
        requireCondition(allowed(sections[target]));
        const row = await service.lookup(
          guild,
          session.owner,
          a.detail.messageId,
          sections[target] as "announcement.edit" | "announcement.delete",
        );
        requireCondition(row.status === "published", "missing");
        a.section = target;
        a.existing = row;
        a.draft = structuredClone(row.draft);
        a.channelId = row.channelId;
        delete a.detail;
        if (target === "delete") a.preview = randomUUID();
      } else if (
        interaction.isButton() &&
        (opensAnnouncementForm(action) ||
          action === "ann-preview" ||
          action === "ann-discard" ||
          action.startsWith("ann-template-"))
      ) {
        const chosen = action.replace(/^ann-(?:open-|template-)?/, "");
        if (
          section === "templates" &&
          ["prev", "next", "remove"].includes(chosen)
        ) {
          if (chosen === "remove") {
            requireCondition(a.templateId, "missing");
            await service.deleteTemplate(guild, session.owner, a.templateId);
            delete a.templateId;
            delete a.templateName;
          } else
            a.page = Math.max(
              0,
              Math.min(10000, a.page + (chosen === "prev" ? -1 : 1)),
            );
          return "update";
        }
        if (chosen === "preview") {
          if (!a.channelId)
            throw new AnnouncementPanelError("chooseDestination");
          requireCondition(
            draft && a.channelId && validateDraft(draft),
            "invalid",
          );
          const fingerprint = JSON.stringify([
            section,
            a.channelId,
            a.existing?.revision,
            draft,
          ]);
          if (a.publishAttempt?.fingerprint !== fingerprint)
            a.publishAttempt = { fingerprint, key: randomUUID() };
          a.preview = a.publishAttempt.key;
          delete a.mass;
          return "update";
        }
        if (chosen === "discard") {
          delete a.draft;
          delete a.preview;
          delete a.existing;
          delete a.section;
          delete a.channelId;
          delete a.choosingChannel;
          delete a.publishAttempt;
          return "update";
        }
        const editing = chosen === "field-edit" || chosen === "link-edit";
        const form = (editing ? chosen.replace(/-edit$/, "") : chosen) as Form;
        requireCondition(
          !editing || (a.editor === form && a.selected !== undefined),
          "invalid",
        );
        requireCondition(validForm(form, section, draft), "invalid");
        const modal = new ModalBuilder()
          .setTitle(l(formLabel(form)).slice(0, 45))
          .setCustomId(customId(session, "ann-submit-" + chosen));
        const input = (
          id: string,
          key: CopyKey,
          limit: number,
          value = "",
          long = false,
        ) => {
          const text = new TextInputBuilder()
            .setCustomId(id)
            .setRequired(false)
            .setMaxLength(limit)
            .setStyle(long ? TextInputStyle.Paragraph : TextInputStyle.Short);
          if (value) text.setValue(value);
          modal.addLabelComponents(
            new LabelBuilder()
              .setLabel(l(key).slice(0, 45))
              .setTextInputComponent(text),
          );
        };
        if (form === "upload")
          modal.addLabelComponents(
            new LabelBuilder()
              .setLabel(l("uploadImage"))
              .setFileUploadComponent(
                new FileUploadBuilder()
                  .setCustomId("image")
                  .setMinValues(1)
                  .setMaxValues(1)
                  .setRequired(true),
              ),
          );
        if (form === "find") input("value", "find", 120);
        if (form === "content")
          input("content", "content", 2000, draft?.content, true);
        if (form === "body") {
          input("title", "heading", 256, draft?.title);
          input(
            "description",
            "description",
            4000,
            draft?.description?.slice(0, 4000),
            true,
          );
          input("titleUrl", "titleUrl", 2048, draft?.titleUrl);
        }
        if (form === "media") {
          input("image", "image", 2048, draft?.image);
          if (draft?.type === "embed") {
            input("thumbnail", "thumbnail", 2048, draft.thumbnail);
            input("author", "author", 256, draft.author);
            input("authorIcon", "authorIcon", 2048, draft.authorIcon);
            input("authorUrl", "authorUrl", 2048, draft.authorUrl);
          }
        }
        if (form === "footer") {
          input("footer", "footer", 2048, draft?.footer, true);
          input("footerIcon", "footerIcon", 2048, draft?.footerIcon);
        }
        if (form === "hex") input("color", "hex", 7, draft?.color);
        if (form === "entry-add" || form === "entry-edit") {
          const field =
            a.selected === undefined ? undefined : draft?.fields?.[a.selected];
          requireCondition(
            a.editor === "entries" && field && draft?.panelKind,
            "invalid",
          );
          const original =
            form === "entry-edit" && a.entry !== undefined
              ? panelEntries(field.value)[a.entry]
              : undefined;
          requireCondition(form === "entry-add" || original, "invalid");
          const entry = parsePanelEntry(original ?? "");
          if (draft.panelKind === "links") {
            input("name", "name", 100, entry.name);
            input("value", "url", 512, entry.url);
          } else {
            const channel = new ChannelSelectMenuBuilder()
              .setCustomId("channel")
              .addChannelTypes(...directoryTypes)
              .setRequired(true);
            if (entry.channelId && guild.channels.cache.has(entry.channelId))
              channel.setDefaultChannels(entry.channelId);
            modal.addLabelComponents(
              new LabelBuilder()
                .setLabel(l("directoryChannel"))
                .setChannelSelectMenuComponent(channel),
            );
            input("english", "englishDescription", 140, entry.english);
            input("russian", "russianDescription", 140, entry.russian);
          }
        }
        if (form === "field" || form === "link") {
          const index = editing ? a.selected! : -1;
          const field = draft?.fields?.[index];
          const link = draft?.links?.[index];
          input(
            "name",
            "name",
            form === "field" ? 256 : 80,
            form === "field" ? field?.name : link?.label,
          );
          input(
            "value",
            form === "field" ? "value" : "url",
            form === "field" ? 1024 : 512,
            form === "field" ? field?.value : link?.url,
            form === "field",
          );
          if (form === "link") input("emoji", "emoji", 100, link?.emoji);
        }
        if (form === "filter") {
          const channel = new ChannelSelectMenuBuilder()
            .setCustomId("channel")
            .addChannelTypes(...destinationChannelTypes)
            .setMinValues(0)
            .setRequired(false);
          if (a.filters.channel && guild.channels.cache.has(a.filters.channel))
            channel.setDefaultChannels(a.filters.channel);
          const actor = new UserSelectMenuBuilder()
            .setCustomId("actor")
            .setMinValues(0)
            .setRequired(false);
          if (a.filters.actor) actor.setDefaultUsers(a.filters.actor);
          const status = new StringSelectMenuBuilder()
            .setCustomId("status")
            .addOptions(
              {
                label: l("anyStatus"),
                value: "any",
                default: !a.filters.status,
              },
              ...statuses.map((key) => ({
                label:
                  l(statusLabels[key]!) +
                  (key === "pending" || key === "editing" || key === "deleting"
                    ? " · " +
                      l(
                        key === "pending"
                          ? "publish"
                          : key === "editing"
                            ? "edit"
                            : "delete",
                      )
                    : ""),
                value: key,
                default: a.filters.status === key,
              })),
            );
          const type = new StringSelectMenuBuilder()
            .setCustomId("type")
            .addOptions(
              { label: l("anyType"), value: "any", default: !a.filters.type },
              {
                label: l("messageType"),
                value: "text",
                default: a.filters.type === "text",
              },
              {
                label: l("embedType"),
                value: "embed",
                default: a.filters.type === "embed",
              },
            );
          modal.addLabelComponents(
            new LabelBuilder()
              .setLabel(l("channel"))
              .setChannelSelectMenuComponent(channel),
            new LabelBuilder()
              .setLabel(l("actorId"))
              .setUserSelectMenuComponent(actor),
            new LabelBuilder()
              .setLabel(l("publicationStatus"))
              .setStringSelectMenuComponent(status),
            new LabelBuilder()
              .setLabel(l("publicationType"))
              .setStringSelectMenuComponent(type),
          );
        }
        if (form === "log")
          modal.addLabelComponents(
            new LabelBuilder().setLabel(l("log")).setChannelSelectMenuComponent(
              new ChannelSelectMenuBuilder()
                .setCustomId("logChannel")
                .addChannelTypes(...destinationChannelTypes)
                .setRequired(true),
            ),
          );
        if (form === "save" || form === "duplicate")
          input("value", "templateName", 80, a.templateName);
        await interaction.showModal(modal);
        return "modal";
      } else if (
        action.startsWith("ann-submit-") &&
        interaction.isModalSubmit()
      ) {
        requireCondition(
          token === String(session.revision),
          "confirmationInvalid",
        );
        const submitted = action.slice("ann-submit-".length);
        const editing = submitted === "field-edit" || submitted === "link-edit";
        const form = (
          editing ? submitted.replace(/-edit$/, "") : submitted
        ) as Form;
        requireCondition(validForm(form, section, draft), "invalid");
        const value = (id: string) =>
          interaction.fields.getTextInputValue(id).trim();
        if (form === "find") {
          requireCondition(
            section === "edit" || section === "delete",
            "invalid",
          );
          const row = await service.lookup(
            guild,
            session.owner,
            value("value"),
            section === "edit" ? "announcement.edit" : "announcement.delete",
          );
          requireCondition(row.status === "published", "missing");
          a.existing = row;
          a.draft = structuredClone(row.draft);
          a.channelId = row.channelId;
          if (section === "delete") a.preview = randomUUID();
        } else if (form === "filter") {
          const channel = interaction.fields
            .getSelectedChannels("channel")
            ?.first()?.id;
          const actor = interaction.fields
            .getSelectedUsers("actor")
            ?.first()?.id;
          const status = interaction.fields.getStringSelectValues("status")[0];
          const type = interaction.fields.getStringSelectValues("type")[0];
          a.filters = {
            ...(channel ? { channel } : {}),
            ...(actor ? { actor } : {}),
            ...(status && statuses.includes(status) ? { status } : {}),
            ...(type === "text" || type === "embed" ? { type } : {}),
          };
          a.page = 0;
        } else if (form === "log") {
          const channel = interaction.fields
            .getSelectedChannels("logChannel", true)
            .first();
          requireCondition(channel, "invalid");
          await service.setLog(guild, session.owner, channel.id);
        } else if (form === "save" || form === "duplicate") {
          requireCondition(draft, "invalid");
          const row = await service.saveTemplate(
            guild,
            session.owner,
            draft,
            value("value"),
            form === "save" ? a.templateId : undefined,
          );
          a.templateId = row.id;
          a.templateName = row.name;
        } else {
          requireCondition(draft, "invalid");
          const next = structuredClone(draft);
          if (form === "content")
            next.content = interaction.fields.getTextInputValue("content");
          if (form === "body") {
            next.title = value("title") || undefined;
            next.description = value("description") || undefined;
            next.titleUrl = value("titleUrl") || undefined;
          }
          if (form === "hex")
            next.color = value("color").replace(/^#/, "") || undefined;
          if (form === "upload") {
            const attachment = interaction.fields
              .getUploadedFiles("image")
              ?.first();
            const image = attachment && (await readStudioImage(attachment));
            if (!image) throw new AnnouncementPanelError("invalidImage");
            delete next.image;
            next.uploadedImage = image;
          }
          if (form === "media") {
            const image = value("image");
            if (image) {
              next.image = image;
              delete next.uploadedImage;
            } else delete next.image;
            if (next.type === "embed") {
              next.thumbnail = value("thumbnail") || undefined;
              next.author = value("author") || undefined;
              next.authorIcon = value("authorIcon") || undefined;
              next.authorUrl = value("authorUrl") || undefined;
            }
          }
          if (form === "footer") {
            next.footer = value("footer") || undefined;
            next.footerIcon = value("footerIcon") || undefined;
          }
          if (form === "entry-add" || form === "entry-edit") {
            const field =
              a.selected === undefined ? undefined : next.fields?.[a.selected];
            requireCondition(
              a.editor === "entries" && field && next.panelKind,
              "invalid",
            );
            const items = panelEntries(field.value);
            const index = form === "entry-add" ? items.length : a.entry;
            requireCondition(
              index !== undefined &&
                index < 25 &&
                (form === "entry-add" || items[index]),
              "invalid",
            );
            let entry: string | undefined;
            if (next.panelKind === "links")
              entry = panelLink(value("name"), value("value"));
            else {
              const channel = interaction.fields
                .getSelectedChannels("channel", true)
                .first();
              const english = value("english");
              const russian = value("russian");
              requireCondition(
                channel &&
                  interaction.guildId === guild.id &&
                  !/[\r\n|]/.test(english + russian),
                "invalid",
              );
              const description =
                english || russian
                  ? " · " + english + (russian ? " | " + russian : "")
                  : "";
              entry = channelMention(channel.id) + description;
            }
            requireCondition(entry, "invalid");
            items[index] = "• " + entry;
            field.value = items.join("\n");
          }
          if (form === "field" || form === "link") {
            requireCondition(
              a.editor === form && (!editing || a.selected !== undefined),
              "invalid",
            );
            const name = value("name");
            const entry = value("value");
            requireCondition(name && entry, "invalid");
            if (form === "field") {
              const fields = (next.fields ??= []);
              const index = editing ? a.selected! : fields.length;
              fields[index] = {
                name,
                value: entry,
                inline: fields[index]?.inline ?? a.draft?.panelKind === "links",
              };
            } else {
              const links = (next.links ??= []);
              const index = editing ? a.selected! : links.length;
              const emoji = value("emoji");
              links[index] = {
                label: name,
                url: entry,
                ...(emoji ? { emoji } : {}),
              };
            }
          }
          if (form === "body" && next.titleUrl && !next.title)
            throw new AnnouncementPanelError("titleDependency");
          if (
            form === "media" &&
            (next.authorIcon || next.authorUrl) &&
            !next.author
          )
            throw new AnnouncementPanelError("authorDependency");
          if (form === "footer" && next.footerIcon && !next.footer)
            throw new AnnouncementPanelError("footerDependency");
          requireCondition(validateDraftShape(next), "invalid");
          a.draft = next;
        }
      } else if (
        ["ann-cancel", "ann-continue"].includes(action) &&
        interaction.isButton()
      ) {
        delete a.preview;
        delete a.mass;
      } else if (action === "ann-mass" && interaction.isButton()) {
        requireCondition(
          a.preview && section !== "delete" && allowed("announcement.mentions"),
        );
        a.mass = true;
      } else if (action === "ann-confirm" && interaction.isButton()) {
        requireCondition(
          a.preview && draft && a.channelId,
          "confirmationInvalid",
        );
        const key = a.preview;
        await service.execute(guild, session.owner, {
          key,
          channelId: a.channelId,
          draft,
          allowMass: a.mass ?? false,
          action:
            section === "edit"
              ? "edit"
              : section === "delete"
                ? "delete"
                : "send",
          existing: a.existing,
        });
        delete a.preview;
        delete a.draft;
        delete a.existing;
        delete a.section;
        delete a.channelId;
        delete a.choosingChannel;
        delete a.publishAttempt;
        delete a.mass;
        return "success";
      } else requireCondition(false, "invalid");
    }
    return "update";
  }
  return { render, handle };
}

function validForm(
  form: Form,
  section: Section,
  draft: AnnouncementDraft | undefined,
) {
  if (section === "settings") return form === "log";
  if (section === "history") return form === "filter";
  if (form === "find") return section === "edit" || section === "delete";
  if (section === "delete" || !draft) return false;
  if (form === "save" || form === "duplicate") return section === "templates";
  return (
    form === "content" ||
    form === "media" ||
    form === "upload" ||
    (draft.type === "embed" &&
      [
        "body",
        "footer",
        "field",
        "link",
        "hex",
        "entry-add",
        "entry-edit",
      ].includes(form))
  );
}
