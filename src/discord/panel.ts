import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  EmbedBuilder,
  StringSelectMenuBuilder,
} from "discord.js";
import type { ServiceStatus } from "../health.js";
import { translate, type Language } from "../localization.js";

export const panelViewId = "prime:manager:view:v1";
export const panelRefreshId = "prime:manager:refresh:v1";

export function statusEmbed(language: Language, status: ServiceStatus) {
  const indicator = (available: boolean) =>
    translate(language, available ? "available" : "unavailable");
  return new EmbedBuilder()
    .setColor(status.gateway && status.database ? 0x15856d : 0xd79a29)
    .setTitle(translate(language, "status"))
    .addFields(
      {
        name: translate(language, "gateway"),
        value: indicator(status.gateway),
        inline: true,
      },
      {
        name: translate(language, "database"),
        value: indicator(status.database),
        inline: true,
      },
    )
    .setTimestamp();
}

export function managementPanel(
  language: Language,
  view: "overview" | "status",
  status: ServiceStatus,
) {
  const embed =
    view === "status"
      ? statusEmbed(language, status)
      : new EmbedBuilder()
          .setColor(0x2458b3)
          .setDescription(translate(language, "panelOverview"));

  embed
    .setTitle(translate(language, "panelTitle"))
    .setFooter({ text: translate(language, "panelFooter") });

  const menu = new StringSelectMenuBuilder()
    .setCustomId(panelViewId)
    .setPlaceholder(translate(language, "panelSelect"))
    .addOptions(
      {
        label: translate(language, "overview"),
        value: "overview",
        default: view === "overview",
      },
      {
        label: translate(language, "status"),
        value: "status",
        default: view === "status",
      },
    );
  const refresh = new ButtonBuilder()
    .setCustomId(panelRefreshId)
    .setStyle(ButtonStyle.Secondary)
    .setLabel(translate(language, "refresh"));

  return {
    embeds: [embed],
    components: [
      new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(menu),
      new ActionRowBuilder<ButtonBuilder>().addComponents(refresh),
    ],
  };
}
