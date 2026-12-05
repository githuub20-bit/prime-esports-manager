import {
  EmbedBuilder,
  SlashCommandBuilder,
  type ButtonInteraction,
  type ChatInputCommandInteraction,
  type ModalSubmitInteraction,
  type AnySelectMenuInteraction,
} from "discord.js";
import type { ManagementService } from "../management/service.js";
import { expandedPanel } from "../management/panel.js";
import { authorize, type Access } from "../authorization.js";
import type { ServiceStatus } from "../health.js";
import {
  isLanguage,
  languages,
  translate,
  type Language,
} from "../localization.js";
import {
  managementPanel,
  panelRefreshId,
  panelViewId,
  statusEmbed,
} from "./panel.js";

export interface RouteContext {
  readonly management?: ManagementService;
  readonly guildId: string;
  readonly language: Language;
  readonly status: () => ServiceStatus;
  readonly setLanguage: (
    guildId: string,
    userId: string,
    language: Language,
  ) => Promise<void>;
}

export interface Route<T> {
  readonly access: Access;
  readonly updateMessage?: boolean;
  readonly direct?: boolean;
  readonly useSessionLanguage?: boolean;
  readonly run: (interaction: T, context: RouteContext) => Promise<void>;
}

const descriptions = {
  manager: "managerDescription",
  help: "helpDescription",
  status: "statusDescription",
  language: "languageDescription",
} as const;

function definition(name: keyof typeof descriptions) {
  const key = descriptions[name];
  return new SlashCommandBuilder()
    .setName(name)
    .setDescription(translate("en", key))
    .setDescriptionLocalization("ru", translate("ru", key));
}

interface Command extends Route<ChatInputCommandInteraction> {
  readonly definition: Pick<SlashCommandBuilder, "name" | "toJSON">;
}

export const commands: readonly Command[] = [
  {
    definition: definition("manager"),
    access: "manager",
    async run(interaction, { language, status, management }) {
      await interaction.editReply(
        management
          ? expandedPanel(language, "overview", status())
          : managementPanel(language, "overview", status()),
      );
    },
  },
  {
    definition: definition("help"),
    access: "member",
    async run(interaction, { language, guildId, management }) {
      const embed = new EmbedBuilder()
        .setColor(0x2458b3)
        .setTitle(translate(language, "helpTitle"));
      for (const command of commands) {
        if (management && command.definition.name === "manager") {
          if (
            interaction.guild &&
            (await management.panelAccess(
              interaction.guild,
              interaction.user.id,
            ))
          ) {
            embed.addFields({
              name: "/manager",
              value: translate(language, "managerDescription"),
            });
          }
          continue;
        }
        if (
          authorize(
            interaction.guildId,
            guildId,
            interaction.memberPermissions,
            command.access,
          )
        )
          continue;
        const name = command.definition.name as keyof typeof descriptions;
        embed.addFields({
          name: "/" + name,
          value: translate(language, descriptions[name]),
        });
      }
      if (management)
        embed.addFields(await management.help(interaction, language));
      await interaction.editReply({ embeds: [embed] });
    },
  },
  {
    definition: definition("status"),
    access: "member",
    async run(interaction, { language, status }) {
      await interaction.editReply({
        embeds: [statusEmbed(language, status())],
      });
    },
  },
  {
    definition: definition("language").addStringOption((option) =>
      option
        .setName("locale")
        .setDescription(translate("en", "languageOption"))
        .setDescriptionLocalization("ru", translate("ru", "languageOption"))
        .addChoices(
          ...Object.entries(languages).map(([value, name]) => ({
            name,
            value,
          })),
        ),
    ),
    access: "member",
    async run(interaction, { guildId, language, setLanguage }) {
      const selected = interaction.options.getString("locale");
      if (selected === null) {
        await interaction.editReply(translate(language, "languageCurrent"));
        return;
      }
      if (!isLanguage(selected)) {
        await interaction.editReply(translate(language, "unknown"));
        return;
      }
      await setLanguage(guildId, interaction.user.id, selected);
      await interaction.editReply(translate(selected, "languageSaved"));
    },
  },
];

export const buttons: ReadonlyMap<string, Route<ButtonInteraction>> = new Map([
  [
    panelRefreshId,
    {
      access: "manager",
      updateMessage: true,
      async run(interaction, { language, status }) {
        await interaction.editReply(
          managementPanel(language, "status", status()),
        );
      },
    },
  ],
]);

export const selectMenus: ReadonlyMap<
  string,
  Route<AnySelectMenuInteraction>
> = new Map([
  [
    panelViewId,
    {
      access: "manager",
      updateMessage: true,
      async run(interaction, { language, status }) {
        const view =
          interaction.isStringSelectMenu() && interaction.values.length === 1
            ? interaction.values[0]
            : undefined;
        if (view !== "overview" && view !== "status") {
          await interaction.followUp({
            content: translate(language, "unknown"),
            flags: "Ephemeral",
          });
          return;
        }
        await interaction.editReply(managementPanel(language, view, status()));
      },
    },
  ],
]);

export const modals: ReadonlyMap<
  string,
  Route<ModalSubmitInteraction>
> = new Map();
