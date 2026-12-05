import { randomUUID } from "node:crypto";
import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ChannelSelectMenuBuilder,
  LabelBuilder,
  ModalBuilder,
  StringSelectMenuBuilder,
  RoleSelectMenuBuilder,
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
  snowflakePattern,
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
  "send" | "embed" | "edit" | "delete" | "history" | "templates" | "settings";
type Form =
  | "content"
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
  return /^ann-open-(content|body|media|footer|field|link|find|filter|log|save|duplicate)$/.test(
    action,
  );
}
const sections: Record<Section, Capability> = {
  send: "announcement.publish",
  embed: "announcement.embed",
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
const messageLink = (row: Publication) =>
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
  page: number;
  filters: { channel?: string; actor?: string; status?: string };
}
function stateFor(session: PanelSession) {
  return (session.announcement ??= { page: 0, filters: {} });
}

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
      if (actions.length) buttons(...actions.slice(0, 2));
      if (actions.length > 2) buttons(...actions.slice(2));
      embed.setDescription(l("intro"));
      return base;
    }
    embed.setTitle(l("title") + " · " + l(allowedSection));
    if (
      a.preview &&
      allowedSection &&
      (allowedSection === "delete" || (draft && validateDraft(draft)))
    ) {
      if (allowedSection === "delete") embed.setDescription(l("confirmDelete"));
      const payload =
        draft && allowedSection !== "delete"
          ? announcementPayload(draft)
          : undefined;
      const controls = [
        button(
          "confirm",
          allowedSection === "send" || allowedSection === "embed"
            ? "publish"
            : "confirm",
          allowedSection === "delete"
            ? ButtonStyle.Danger
            : ButtonStyle.Success,
        ),
        button("cancel", allowedSection === "delete" ? "cancel" : "editDraft"),
      ];
      if (
        payload &&
        allowed("announcement.mentions") &&
        /@everyone|@here|<@&\d+>/.test(draft!.content)
      )
        controls.push(button("mass", "mass", ButtonStyle.Danger));
      if (a.existing?.messageId)
        controls.push(
          new ButtonBuilder()
            .setStyle(ButtonStyle.Link)
            .setLabel(l("open"))
            .setURL(messageLink(a.existing)),
        );
      if (a.channelId)
        controls.push(
          new ButtonBuilder()
            .setStyle(ButtonStyle.Link)
            .setLabel(l("channel"))
            .setURL(
              "https://discord.com/channels/" + guild.id + "/" + a.channelId,
            ),
        );
      buttons(...controls);
      if (payload?.components.length) components.push(...payload.components);
      if (payload?.embeds.length)
        return {
          ...base,
          content: payload.content || null,
          embeds: payload.embeds,
          allowedMentions: payload.allowedMentions,
        };
      return { ...base, content: payload?.content || null };
    }
    embed.setDescription(l("draft"));
    const forms: Form[] = [];
    const composerControls: ButtonBuilder[] = [];
    const shortcuts: Option[] = [];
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
              l(row.draft.type === "embed" ? "embed" : "send") +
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
        ...rows.slice(0, historyPageSize).flatMap((row) =>
          row.status === "published" && row.messageId
            ? (["edit", "delete"] as const)
                .filter((kind) => allowed(sections[kind]))
                .map((kind) => ({
                  label: l(kind) + " · " + row.messageId,
                  value: kind + ":" + row.messageId,
                }))
            : [],
        ),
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
              Object.entries(sections).map(([key, cap]) => [
                cap,
                l(key as Section),
              ]),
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
      const rows = await service.templates(guild.id, a.page);
      select("template", [
        ...options(["newTemplate"]),
        ...defaultTemplateNames.map((names, i) => ({
          label: names[languageIndex[language]],
          value: "default-" + i,
        })),
        ...rows.map((row) => ({ label: row.name, value: row.id })),
      ]);
      if (draft)
        forms.push(
          "save",
          "duplicate",
          "content",
          "body",
          "media",
          "footer",
          "field",
          "link",
        );
      if (a.templateName) embed.setDescription(entityName(a.templateName));
      if (a.templateId)
        shortcuts.push({ label: l("removeTemplate"), value: "remove" });
      if (a.page > 0)
        shortcuts.push({ label: "‹ " + t(language, "back"), value: "prev" });
      if (rows.length === 14) shortcuts.push({ label: "›", value: "next" });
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
        if (draft.type === "embed") forms.push("footer", "field", "link");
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
    if (
      draft &&
      (allowedSection === "send" ||
        allowedSection === "embed" ||
        allowedSection === "edit" ||
        allowedSection === "templates")
    ) {
      const refs = [
        ...(draft.fields ?? []).map(
          (f, i) => i + 1 + ". " + entityName(f.name),
        ),
        ...(draft.links ?? []).map(
          (link, i) => i + 1 + ". [" + entityName(link.label) + "]",
        ),
      ];
      if (refs.length)
        embed.addFields({
          name: l("field") + " / " + l("link"),
          value: refs.join("\n").slice(0, 1024),
        });
    }
    const formButtons = forms.map((form) =>
      button(
        "open-" + form,
        draft?.type === "text" && form === "content"
          ? "write"
          : draft?.type === "text" && form === "media"
            ? "imageOnly"
            : form,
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
    for (let i = 0; i < formButtons.length; i += 5)
      buttons(...formButtons.slice(i, i + 5));
    if (composerControls.length) buttons(...composerControls);
    return base;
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
      if (next === "send" || next === "embed") {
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
      a.section = next;
      a.page = 0;
      delete a.preview;
      delete a.settingsView;
      delete a.pendingChannels;
    } else {
      const section = a.section;
      requireCondition(section && allowed(sections[section]));
      if (
        action === "ann-channel" &&
        chosen &&
        interaction.isStringSelectMenu()
      ) {
        requireCondition(section === "send" || section === "embed");
        await service.selectDestination(guild, session.owner, chosen);
        a.channelId = chosen;
        delete a.choosingChannel;
      } else if (action === "ann-change-channel" && interaction.isButton()) {
        requireCondition(section === "send" || section === "embed");
        a.choosingChannel = true;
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
      } else if (action === "ann-template" && chosen) {
        requireCondition(section === "templates");
        if (chosen === "newTemplate") {
          a.draft = { type: "embed", content: "" };
          delete a.templateId;
          delete a.templateName;
          return "update";
        }
        const row = (await service.templates(guild.id, a.page)).find(
          (row) => row.id === chosen,
        );
        const starter = /^default-\d$/.test(chosen)
          ? templateStarter(Number(chosen.slice(8)), language)
          : undefined;
        requireCondition(row || starter, "missing");
        a.draft = row
          ? structuredClone(row.draft)
          : {
              type: "embed",
              content: "",
              title: starter!.name,
              color: presets.blue,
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
          const [target, id] = chosen.split(":");
          requireCondition(
            id &&
              (target === "edit" || target === "delete") &&
              allowed(sections[target]),
          );
          const row = await service.lookup(
            guild,
            session.owner,
            id,
            target === "edit" ? "announcement.edit" : "announcement.delete",
          );
          requireCondition(row.status === "published", "missing");
          a.section = target;
          a.existing = row;
          a.draft = structuredClone(row.draft);
          a.channelId = row.channelId;
          if (target === "delete") a.preview = randomUUID();
        }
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
        const form = chosen as Form;
        requireCondition(validForm(form, section, draft), "invalid");
        const modal = new ModalBuilder()
          .setTitle(l(form).slice(0, 45))
          .setCustomId(customId(session, "ann-submit-" + form));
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
          input("color", "color", 12, draft?.color);
        }
        if (form === "media") {
          input("image", "image", 2048, draft?.image);
          if (draft?.type === "embed") {
            input("thumbnail", "thumbnail", 2048, draft.thumbnail);
            input("author", "author", 256, draft.author);
            input("authorIcon", "authorIcon", 2048, draft.authorIcon);
          }
        }
        if (form === "footer") {
          input("footer", "footer", 2048, draft?.footer, true);
          input("footerIcon", "footerIcon", 2048, draft?.footerIcon);
          input("timestamp", "timestamp", 1, draft?.timestamp ? "1" : "0");
        }
        if (form === "field" || form === "link") {
          input("number", "number", 2);
          input("name", "name", form === "field" ? 256 : 80);
          input(
            "value",
            form === "field" ? "value" : "url",
            form === "field" ? 1024 : 512,
            "",
            form === "field",
          );
          if (form === "field") input("inline", "inline", 1);
        }
        if (form === "filter") {
          input("channel", "channelId", 20, a.filters.channel);
          input("actor", "actorId", 20, a.filters.actor);
          input("status", "filterStatus", 12, a.filters.status);
        }
        if (form === "log") input("value", "log", 20);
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
        const form = action.slice("ann-submit-".length) as Form;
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
          const channel = value("channel"),
            actor = value("actor"),
            status = value("status");
          requireCondition(
            (!channel || snowflakePattern.test(channel)) &&
              (!actor || snowflakePattern.test(actor)) &&
              (!status || statuses.includes(status)),
            "invalid",
          );
          a.filters = {
            ...(channel ? { channel } : {}),
            ...(actor ? { actor } : {}),
            ...(status ? { status } : {}),
          };
          a.page = 0;
        } else if (form === "log")
          await service.setLog(guild, session.owner, value("value"));
        else if (form === "save" || form === "duplicate") {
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
            const color = value("color").toLowerCase();
            next.color =
              (Object.hasOwn(presets, color)
                ? presets[color]
                : color.replace(/^#/, "")) || undefined;
          }
          if (form === "media") {
            const image = value("image");
            if (image) next.image = image;
            else delete next.image;
            if (next.type === "embed") {
              next.thumbnail = value("thumbnail") || undefined;
              next.author = value("author") || undefined;
              next.authorIcon = value("authorIcon") || undefined;
            }
          }
          if (form === "footer") {
            requireCondition(
              ["", "0", "1"].includes(value("timestamp")),
              "invalid",
            );
            next.footer = value("footer") || undefined;
            next.footerIcon = value("footerIcon") || undefined;
            next.timestamp = value("timestamp") === "1";
          }
          if (form === "field" || form === "link") {
            const rows =
              form === "field"
                ? [...(next.fields ?? [])]
                : [...(next.links ?? [])];
            const number = value("number"),
              index = number ? Number(number) - 1 : rows.length,
              entry = value("value"),
              name = value("name");
            requireCondition(
              (!number || /^[1-9]\d?$/.test(number)) &&
                index >= 0 &&
                index <= rows.length,
              "invalid",
            );
            if (!entry) {
              requireCondition(index < rows.length, "invalid");
              rows.splice(index, 1);
            } else {
              requireCondition(name, "invalid");
              if (form === "field")
                requireCondition(
                  ["", "0", "1"].includes(value("inline")),
                  "invalid",
                );
              rows[index] =
                form === "field"
                  ? { name, value: entry, inline: value("inline") === "1" }
                  : { label: name, url: entry };
            }
            if (form === "field")
              next.fields = rows as NonNullable<AnnouncementDraft["fields"]>;
            else next.links = rows as NonNullable<AnnouncementDraft["links"]>;
          }
          requireCondition(
            validateDraft(next) || validateDraftShape(next),
            "invalid",
          );
          a.draft = next;
        }
      } else if (action === "ann-cancel" && interaction.isButton())
        delete a.preview;
      else if (
        (action === "ann-confirm" || action === "ann-mass") &&
        interaction.isButton()
      ) {
        requireCondition(
          a.preview && draft && a.channelId,
          "confirmationInvalid",
        );
        const key = a.preview;
        await service.execute(guild, session.owner, {
          key,
          channelId: a.channelId,
          draft,
          allowMass: action === "ann-mass",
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
    (draft.type === "embed" &&
      ["body", "footer", "field", "link"].includes(form))
  );
}
