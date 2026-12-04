import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  EmbedBuilder,
  StringSelectMenuBuilder,
  RoleSelectMenuBuilder,
  UserSelectMenuBuilder,
} from "discord.js";
import type { ServiceStatus } from "../health.js";
import type { Language } from "../localization.js";
import { translate } from "../localization.js";
import { panelRefreshId, statusEmbed } from "../discord/panel.js";
import { wording } from "./text.js";

export const navigationId = "prime:management:view";
export const historyId = "prime:management:history";
export const temporaryId = "prime:management:temporary";
export const inspectRoleId = "prime:management:role";
export const caseLookupId = "prime:management:case-lookup";
export const caseModalId = "prime:management:case-submit";
export const staffId = "prime:management:staff";
export const auditId = "prime:management:audit";
const views = [
  "overview",
  "role",
  "temporary",
  "moderate",
  "history",
  "audit",
  "staff",
  "status",
] as const;
type View = (typeof views)[number];
const hints = {
  role: "roleHint",
  temporary: "tempHint",
  moderate: "modHint",
  history: "historyHint",
  audit: "auditHint",
  staff: "staffHint",
} as const;

export function expandedPanel(
  language: Language,
  value: string,
  status: ServiceStatus,
) {
  const view = views.find((item) => item === value) ?? "overview";
  const embed =
    view === "status"
      ? statusEmbed(language, status)
      : new EmbedBuilder().setColor(0x2458b3).setTitle(wording(language, view));
  if (view === "overview") embed.setDescription("Prime Tanki eSports");
  if (view in hints)
    embed.setDescription(
      wording(language, hints[view as Exclude<View, "overview" | "status">]),
    );
  embed.setFooter({ text: "Prime Tanki eSports" });
  const navigation =
    new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(
      new StringSelectMenuBuilder().setCustomId(navigationId).addOptions(
        views.map((item) => ({
          label: wording(language, item),
          value: item,
          default: item === view,
        })),
      ),
    );
  if (view === "role")
    return {
      embeds: [embed],
      components: [
        navigation,
        new ActionRowBuilder<RoleSelectMenuBuilder>().addComponents(
          new RoleSelectMenuBuilder()
            .setCustomId(inspectRoleId)
            .setPlaceholder(wording(language, "role")),
        ),
      ],
    };
  if (view === "moderate")
    return {
      embeds: [embed],
      components: [
        navigation,
        new ActionRowBuilder<ButtonBuilder>().addComponents(
          new ButtonBuilder()
            .setCustomId(caseLookupId)
            .setLabel(wording(language, "caseLookup"))
            .setStyle(ButtonStyle.Secondary),
        ),
      ],
    };
  if (view === "history")
    return {
      embeds: [embed],
      components: [
        navigation,
        new ActionRowBuilder<UserSelectMenuBuilder>().addComponents(
          new UserSelectMenuBuilder()
            .setCustomId(historyId)
            .setPlaceholder(wording(language, "target")),
        ),
      ],
    };
  if (
    view === "temporary" ||
    view === "audit" ||
    view === "status" ||
    view === "staff"
  )
    return {
      embeds: [embed],
      components: [
        navigation,
        new ActionRowBuilder<ButtonBuilder>().addComponents(
          new ButtonBuilder()
            .setCustomId(
              view === "temporary"
                ? temporaryId
                : view === "audit"
                  ? auditId
                  : view === "staff"
                    ? staffId
                    : panelRefreshId,
            )
            .setLabel(
              view === "status"
                ? translate(language, "refresh")
                : wording(language, "recent"),
            )
            .setStyle(ButtonStyle.Secondary),
        ),
      ],
    };
  return { embeds: [embed], components: [navigation] };
}
