import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ChannelSelectMenuBuilder,
  EmbedBuilder,
  RoleSelectMenuBuilder,
  StringSelectMenuBuilder,
  UserSelectMenuBuilder,
} from "discord.js";
import type { Language } from "../localization.js";
import { t, suite } from "../localization/suite.js";
import { ui, workflow } from "../localization/workflows.js";
import { destinationChannelTypes } from "../management/discord.js";
import { wording, phrases } from "../management/text.js";
import { channelFields, roleFields } from "../verification/entrance.js";
import { channelActions, memberActions } from "./actions.js";
import { categoryLabel } from "../logging/labels.js";
import { logCategories } from "../logging/events.js";
import { announcementCopy } from "../announcements/copy.js";
import { copy as autoCopy } from "../automod/panel.js";
import { registrationLabel } from "../verification/registration-panel.js";
import {
  customId,
  panelViews,
  type PanelSession,
  type PanelView,
} from "./session.js";

export function label(language: Language, view: PanelView) {
  if (view === "announcements") return announcementCopy(language, "title");
  if (view === "automod") return autoCopy(language, "title");
  if (view === "verification") return registrationLabel(language, "title");
  return view in suite
    ? t(language, view as keyof typeof suite)
    : wording(language, view as keyof typeof phrases);
}
const entranceFields = [...channelFields, ...roleFields] as const;
export interface PanelDetails {
  registrationAvailable?: boolean;
  member?: string | null;
  role?: string | null;
  blocked?: string[];
  assignments?: { id: string; label: string }[];
}
export function panelLayout(
  language: Language,
  session: PanelSession,
  embed: EmbedBuilder,
  hasNext: boolean,
  testMode: boolean,
  canConfigure: boolean,
  selectedChannel?: string,
  details: PanelDetails = {},
) {
  const view = session.view;
  const compact = view === "role" || view === "temporary";
  const navigation = new StringSelectMenuBuilder()
    .setCustomId(customId(session, "navigate"))
    .addOptions(
      panelViews
        .filter(
          (name) =>
            name !== "verification" || details.registrationAvailable !== false,
        )
        .map((name) => ({
          label: label(language, name),
          value: name,
          default: name === view,
        })),
    );
  if (compact) {
    for (const key of ["home", "back", "refresh", "close"] as const)
      navigation.addOptions({ label: t(language, key), value: "nav-" + key });
    if ((view === "temporary" || session.roleHistory) && session.page > 0)
      navigation.addOptions({
        label: wording(language, "previous"),
        value: "nav-previous",
      });
    if ((view === "temporary" || session.roleHistory) && hasNext)
      navigation.addOptions({
        label: wording(language, "next"),
        value: "nav-next",
      });
  }
  const rows: Array<
    ActionRowBuilder<
      | ButtonBuilder
      | StringSelectMenuBuilder
      | ChannelSelectMenuBuilder
      | UserSelectMenuBuilder
      | RoleSelectMenuBuilder
    >
  > = [
    new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(navigation),
  ];
  const button = (
    id: string,
    text: string,
    style = ButtonStyle.Secondary,
    disabled = false,
  ) =>
    new ButtonBuilder()
      .setCustomId(customId(session, id))
      .setLabel(text)
      .setStyle(style)
      .setDisabled(disabled);
  const buttons = (...values: ButtonBuilder[]) =>
    rows.push(new ActionRowBuilder<ButtonBuilder>().addComponents(...values));
  const blocked = (action: string) =>
    details.blocked?.includes(action) ?? false;
  const select = (id: string, builder: StringSelectMenuBuilder) =>
    rows.push(
      new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(
        builder.setCustomId(customId(session, id)),
      ),
    );
  if (!compact)
    buttons(
      button("home", t(language, "home")),
      button("back", t(language, "back")),
      button("refresh", t(language, "refresh")),
      button("close", t(language, "close")),
    );
  function channel() {
    const selector = new ChannelSelectMenuBuilder()
      .setCustomId(customId(session, "channel"))
      .setPlaceholder(t(language, "chooseChannel"))
      .addChannelTypes(...destinationChannelTypes);
    if (selectedChannel) selector.setDefaultChannels(selectedChannel);
    rows.push(
      new ActionRowBuilder<ChannelSelectMenuBuilder>().addComponents(selector),
    );
  }
  if (["members", "role", "temporary", "moderate", "cases"].includes(view)) {
    const choice = new UserSelectMenuBuilder()
      .setCustomId(customId(session, "member"))
      .setPlaceholder(ui(language, "memberChoice"));
    const selected =
      details.member === undefined ? session.target : details.member;
    if (selected) choice.setDefaultUsers(selected);
    rows.push(
      new ActionRowBuilder<UserSelectMenuBuilder>().addComponents(choice),
    );
  }
  const roles = () => {
    const choice = new RoleSelectMenuBuilder()
      .setCustomId(customId(session, "role"))
      .setPlaceholder(t(language, "chooseRole"));
    const selected =
      details.role === undefined
        ? view === "entrance"
          ? undefined
          : session.role
        : details.role;
    if (selected) choice.setDefaultRoles(selected);
    rows.push(
      new ActionRowBuilder<RoleSelectMenuBuilder>().addComponents(choice),
    );
  };
  if (compact) {
    roles();
    const pair = !!session.target && !!session.role;
    if (view === "role") {
      buttons(
        button(
          "form-add",
          ui(language, "add"),
          ButtonStyle.Success,
          !pair || blocked("add"),
        ),
        button(
          "form-remove",
          ui(language, "remove"),
          ButtonStyle.Danger,
          !pair || blocked("remove"),
        ),
        button(
          "form-temp",
          ui(language, "temp"),
          ButtonStyle.Primary,
          !pair || blocked("temp"),
        ),
      );
      buttons(
        button(
          "member-roles",
          ui(language, "memberRoles"),
          ButtonStyle.Secondary,
          !session.target || blocked("member-roles"),
        ),
        button(
          "role-info",
          ui(language, "roleInfo"),
          ButtonStyle.Secondary,
          !session.role || blocked("role-info"),
        ),
        button(
          "role-history",
          ui(language, "roleHistory"),
          ButtonStyle.Secondary,
          !session.target || blocked("role-history"),
        ),
      );
    } else {
      if (details.assignments?.length)
        select(
          "assignment",
          new StringSelectMenuBuilder()
            .setPlaceholder(ui(language, "chooseAssignment"))
            .addOptions(
              details.assignments.map((row) => ({
                label: row.label.slice(0, 100),
                value: row.id,
                default: session.assignment === row.id,
              })),
            ),
        );
      buttons(
        button(
          "form-temp",
          ui(language, "temp"),
          ButtonStyle.Primary,
          !pair || blocked("temp"),
        ),
        button(
          "form-extend",
          ui(language, "extend"),
          ButtonStyle.Secondary,
          blocked("extend"),
        ),
        button(
          "form-shorten",
          ui(language, "shorten"),
          ButtonStyle.Secondary,
          blocked("shorten"),
        ),
        button(
          "form-cancel",
          ui(language, "cancel"),
          ButtonStyle.Danger,
          blocked("cancel"),
        ),
      );
    }
  }
  if (view === "moderate") {
    channel();
    const choices = (
      [
        ...(session.target ? memberActions : []),
        "unban",
        ...channelActions,
      ] as const
    ).filter((value) => !blocked(value));
    if (choices.length)
      select(
        "choose-form",
        new StringSelectMenuBuilder()
          .setPlaceholder(t(language, "chooseAction"))
          .addOptions(
            choices.map((value) => ({
              label: ui(language, value),
              value,
              default: session.operation === value,
            })),
          ),
      );
  }
  if (view === "cases")
    buttons(button("form-case", wording(language, "caseLookup")));
  if (
    ["cases", "audit", "server", "staff"].includes(view) &&
    (session.page > 0 || hasNext)
  )
    buttons(
      ...(session.page > 0
        ? [button("previous", wording(language, "previous"))]
        : []),
      ...(hasNext ? [button("next", wording(language, "next"))] : []),
    );
  if (view === "language")
    select(
      "language",
      new StringSelectMenuBuilder().addOptions(
        [
          { label: "Azərbaycan dili", value: "az" },
          { label: "English", value: "en" },
          { label: "Русский", value: "ru" },
        ].map((item) => ({ ...item, default: item.value === language })),
      ),
    );
  if (view === "logging" && canConfigure) {
    select(
      "category",
      new StringSelectMenuBuilder()
        .setPlaceholder(t(language, "chooseCategory"))
        .addOptions(
          logCategories.map((category) => ({
            label: categoryLabel(language, category),
            value: category,
            default: session.category === category,
          })),
        ),
    );
    if (session.category) {
      channel();
      buttons(
        button("enable", ui(language, "enable"), ButtonStyle.Success),
        button("disable", ui(language, "disable")),
        button("form-retention", ui(language, "retention")),
        button("form-log-channel", t(language, "channelId")),
        button(
          "test-log",
          ui(language, "testLog"),
          ButtonStyle.Primary,
          !selectedChannel,
        ),
      );
    }
  }
  if (view === "entrance" && canConfigure) {
    select(
      "setting",
      new StringSelectMenuBuilder()
        .setPlaceholder(t(language, "chooseField"))
        .addOptions(
          entranceFields.map((field) => ({
            label: t(language, field),
            value: field,
            default: session.setting === field,
          })),
        ),
    );
    if (channelFields.some((field) => field === session.setting)) channel();
    else if (roleFields.some((field) => field === session.setting)) roles();
    buttons(
      button("form-copy", t(language, "editCopy")),
      button("form-links", t(language, "editLinks")),
      button("preview", t(language, "preview")),
      button("publish", t(language, "publish"), ButtonStyle.Primary),
      session.setting === "testRole" || session.setting === "unverified"
        ? button("clear", t(language, "clear"))
        : button("publicAz", t(language, "publicAz")),
    );
  }
  if (view === "server" && canConfigure)
    buttons(
      button("form-resolution", t(language, "review")),
      ...(testMode
        ? [button("test", t(language, "test"), ButtonStyle.Danger)]
        : []),
      button("reconcile", t(language, "recoverPublish")),
    );
  return {
    embeds: [embed],
    components: rows,
    allowedMentions: { parse: [] as [] },
  };
}

export function mutationLabel(language: Language, action: string) {
  return Object.hasOwn(workflow, action)
    ? ui(language, action as keyof typeof workflow)
    : t(language, "chooseAction");
}
