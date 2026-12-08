import { Rejection } from "../management/discord.js";
import { webAccessContext } from "../management/web-access-context.js";
import type { createPlatformDirectory } from "../management/platform-access.js";
import { opensAnnouncementForm } from "../announcements/panel.js";
import {
  isPanelComponent,
  isPanelForm,
  type ManagerPanel,
} from "../panel/service.js";
import {
  finishVerificationId,
  type Entrance,
} from "../verification/entrance.js";
import type { LogEvent } from "../logging/events.js";
import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  MessageFlags,
  type Interaction,
} from "discord.js";
import { errorNoticeMs, expireReply } from "./cleanup.js";
import { discordOAuthLifetimeMs } from "../verification/discord-oauth.js";
import { managementCommands } from "../management/commands.js";
import {
  auditId,
  caseLookupId,
  caseModalId,
  expandedPanel,
  historyId,
  inspectRoleId,
  staffId,
  navigationId,
  temporaryId,
} from "../management/panel.js";
import { panelRefreshId } from "./panel.js";
import { wording } from "../management/text.js";
import type { Logger } from "pino";
import { authorize } from "../authorization.js";
import { resolveLanguage, translate } from "../localization.js";
import { errorDetails } from "../logger.js";
import {
  buttons,
  commands,
  modals,
  selectMenus,
  type Route,
  type RouteContext,
} from "./routes.js";

type RoutedInteraction = Extract<Interaction, { deferred: boolean }>;

type Dependencies = Omit<RouteContext, "language"> & {
  readonly logger: Logger;
  readonly panel?: ManagerPanel;
  readonly entrance?: Entrance;
  readonly registrationEnabled?: boolean;
  readonly record?: (event: LogEvent) => void;
  readonly getLanguage: (guildId: string, userId: string) => Promise<unknown>;
  readonly platformAccess?: (
    guildId: string,
    userId: string,
  ) => ReturnType<ReturnType<typeof createPlatformDirectory>["access"]>;
};

export function createInteractionRouter(deps: Dependencies) {
  async function dispatch<T extends RoutedInteraction>(
    interaction: T,
    route: Route<T> | undefined,
  ) {
    let language = resolveLanguage(undefined, interaction.locale);
    let updatingMessage = false;
    try {
      const denial = authorize(
        interaction.guildId,
        deps.guildId,
        interaction.memberPermissions,
        route?.access ?? "member",
      );
      const access =
        !denial && route && interaction.guildId && deps.platformAccess
          ? await deps.platformAccess(interaction.guildId, interaction.user.id)
          : undefined;
      const platformDenied = access && (!access.ok || !access.grants.length);
      if (denial || !route || platformDenied) {
        if ((denial || platformDenied) && interaction.guildId === deps.guildId)
          deps.record?.({
            eventKey: "denied:" + interaction.id,
            category: "command-logs",
            action: "commandDenied",
            actorId: interaction.user.id,
          });
        await interaction.reply({
          content: translate(
            language,
            denial ?? (platformDenied ? "failed" : "unknown"),
          ),
          flags: MessageFlags.Ephemeral,
        });
        expireReply(() => interaction.deleteReply(), errorNoticeMs);
        return;
      }

      const component =
        interaction.isMessageComponent() ||
        (interaction.isModalSubmit() && interaction.isFromMessage());
      if (route.updateMessage && component) {
        await interaction.deferUpdate();
        updatingMessage = true;
      } else if (!route.direct) {
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });
      }

      if (!route.useSessionLanguage) {
        try {
          language = resolveLanguage(
            await deps.getLanguage(deps.guildId, interaction.user.id),
            interaction.locale,
          );
        } catch (error) {
          deps.logger.warn(
            errorDetails(error),
            "Language preference lookup failed",
          );
        }
      }
      if (interaction.isChatInputCommand())
        deps.record?.({
          eventKey: "command:" + interaction.id,
          category: "command-logs",
          action: "command",
          actorId: interaction.user.id,
          after: { command: interaction.commandName },
        });
      if (access?.ok && interaction.guildId)
        await webAccessContext.run(
          {
            guildId: interaction.guildId,
            actorId: interaction.user.id,
            decisions: access.decisions,
          },
          () => route.run(interaction, { ...deps, language }),
        );
      else await route.run(interaction, { ...deps, language });
    } catch (error) {
      if (interaction.guildId === deps.guildId)
        deps.record?.({
          eventKey: "interaction-error:" + interaction.id,
          category: "command-logs",
          action: "commandError",
          actorId: interaction.user.id,
        });
      deps.logger.error(
        {
          ...errorDetails(error),
          interactionId: interaction.id,
          acknowledgement: interaction.deferred
            ? "deferred"
            : interaction.replied
              ? "replied"
              : "pending",
          elapsedMs: Date.now() - interaction.createdTimestamp,
        },
        "Interaction failed",
      );
      const payload = {
        content: translate(language, "failed"),
        flags: MessageFlags.Ephemeral,
      } as const;
      try {
        if (updatingMessage || interaction.replied) {
          const message = await interaction.followUp(payload);
          expireReply(
            () => interaction.webhook.deleteMessage(message.id),
            errorNoticeMs,
          );
        } else {
          if (interaction.deferred)
            await interaction.editReply({ content: payload.content });
          else await interaction.reply(payload);
          expireReply(() => interaction.deleteReply(), errorNoticeMs);
        }
      } catch (responseError) {
        deps.logger.warn(
          errorDetails(responseError),
          "Could not send interaction error response",
        );
      }
    }
  }

  return async (interaction: Interaction) => {
    const panel = deps.panel;
    const entrance = deps.entrance;
    if (
      panel &&
      interaction.isChatInputCommand() &&
      interaction.commandName === "manager"
    ) {
      await dispatch(interaction, {
        access: "member",
        run: (input, { language }) => panel.open(input, language),
      });
      return;
    }
    if (
      panel &&
      (interaction.isButton() ||
        interaction.isStringSelectMenu() ||
        interaction.isUserSelectMenu() ||
        interaction.isRoleSelectMenu() ||
        interaction.isChannelSelectMenu() ||
        interaction.isModalSubmit()) &&
      isPanelComponent(interaction.customId)
    ) {
      const action = interaction.customId.split(":")[2] ?? "";
      const studioModal =
        interaction.isButton() && opensAnnouncementForm(action);
      const direct =
        studioModal ||
        (interaction.isButton() && action.startsWith("auto-form-")) ||
        (interaction.isButton() && action.startsWith("verify-form-")) ||
        (interaction.isButton() && isPanelForm(interaction.customId)) ||
        (interaction.isStringSelectMenu() && action === "choose-form");
      await dispatch(interaction, {
        access: "member",
        direct,
        useSessionLanguage: studioModal,
        updateMessage:
          !direct &&
          (!interaction.isModalSubmit() ||
            /^(submit-logging$|ann-submit-|auto-submit-|verify-submit-)/.test(
              action,
            )),
        run: (input, { language }) => panel.interact(input, language),
      });
      return;
    }
    if (
      entrance &&
      interaction.isButton() &&
      interaction.customId === finishVerificationId
    ) {
      await dispatch(interaction, {
        access: "member",
        async run(input, { language }) {
          if (!input.guild) return;
          try {
            const authorizationUrl = await entrance.publicRequest(
              input.guild,
              input.user.id,
              input.channelId,
              input.message.id,
              input.id,
              () => input.deleteReply(),
            );
            const instructions = (
              deps.registrationEnabled
                ? {
                    en: "Authorize your Discord account, then enter your own current Prime Tanki nickname to register.",
                    ru: "Авторизуйте свой аккаунт Discord, затем введите свой текущий игровой ник Prime Tanki.",
                    az: "Discord hesabınızı təsdiqləyin və qeydiyyat üçün Prime Tanki-dəki öz cari ləqəbinizi daxil edin.",
                  }
                : {
                    en: "Discord identity test. You can sign in on the official eSports site separately. This test confirms only your Discord account.",
                    ru: "Проверка аккаунта Discord. На официальный сайт eSports можно войти отдельно. Здесь подтверждается только аккаунт Discord.",
                    az: "Discord hesabının yoxlanması. Rəsmi eSports saytına ayrıca daxil ola bilərsiniz. Burada yalnız Discord hesabı təsdiqlənir.",
                  }
            )[language];
            if (authorizationUrl) {
              const label = {
                en: "Authorize Discord",
                ru: "Авторизоваться в Discord",
                az: "Discord-da avtorizasiya",
              }[language];
              await input.editReply({
                content: instructions,
                components: [
                  new ActionRowBuilder<ButtonBuilder>().addComponents(
                    new ButtonBuilder()
                      .setStyle(ButtonStyle.Link)
                      .setLabel(label)
                      .setURL(authorizationUrl),
                  ),
                ],
              });
              expireReply(() => input.deleteReply(), discordOAuthLifetimeMs);
            } else {
              await input.editReply(
                {
                  en: "Discord authorization is temporarily unavailable. Try again later.",
                  ru: "Авторизация Discord временно недоступна. Попробуйте позже.",
                  az: "Discord avtorizasiyası müvəqqəti əlçatan deyil. Sonra yenidən cəhd edin.",
                }[language],
              );
              expireReply(() => input.deleteReply(), errorNoticeMs);
            }
          } catch (error) {
            if (!(error instanceof Rejection)) throw error;
            await input.editReply(wording(language, error.reason));
            expireReply(() => input.deleteReply(), errorNoticeMs);
          }
        },
      });
      return;
    }
    const management = deps.management;
    if (
      management &&
      interaction.isChatInputCommand() &&
      managementCommands.some(
        (command) => command.name === interaction.commandName,
      )
    ) {
      await dispatch(interaction, {
        access: "member",
        run: (input, { language }) => management.command(input, language),
      });
      return;
    }
    if (
      management &&
      interaction.isChatInputCommand() &&
      interaction.commandName === "manager"
    ) {
      const route = commands.find(
        (command) => command.definition.name === "manager",
      );
      if (!route) return;
      await dispatch(interaction, {
        access: "member",
        async run(input, context) {
          if (
            !input.guild ||
            !(await management.panelAccess(input.guild, input.user.id))
          ) {
            await input.editReply(wording(context.language, "denied"));
            return;
          }
          await route.run(input, context);
        },
      });
      return;
    }
    if (
      management &&
      interaction.isButton() &&
      interaction.customId === caseLookupId
    ) {
      await dispatch(interaction, {
        access: "member",
        direct: true,
        run: (input, { language }) => management.openCaseModal(input, language),
      });
      return;
    }
    if (
      management &&
      interaction.isModalSubmit() &&
      interaction.customId === caseModalId
    ) {
      await dispatch(interaction, {
        access: "member",
        run: (input, { language }) => management.panelCase(input, language),
      });
      return;
    }
    if (
      management &&
      interaction.isButton() &&
      (/^prime:(confirm|page):/.test(interaction.customId) ||
        [auditId, temporaryId, staffId].includes(interaction.customId))
    ) {
      await dispatch(interaction, {
        access: "member",
        run: (input, { language }) =>
          input.customId === staffId
            ? management.panelStaff(input, language)
            : input.customId === auditId || input.customId === temporaryId
              ? management.panelPage(
                  input,
                  language,
                  input.customId === auditId ? "audit" : "temporary",
                )
              : management.button(input, language),
      });
      return;
    }
    if (
      management &&
      interaction.isRoleSelectMenu() &&
      interaction.customId === inspectRoleId
    ) {
      const id = interaction.values[0];
      await dispatch(
        interaction,
        id
          ? {
              access: "member",
              run: (input, { language }) =>
                management.panelRole(input, language, id),
            }
          : undefined,
      );
      return;
    }
    if (
      management &&
      interaction.isUserSelectMenu() &&
      interaction.customId === historyId
    ) {
      const target = interaction.values[0];
      await dispatch(
        interaction,
        target
          ? {
              access: "member",
              run: (input, { language }) =>
                management.panelPage(input, language, "history", target),
            }
          : undefined,
      );
      return;
    }
    if (
      management &&
      ((interaction.isStringSelectMenu() &&
        interaction.customId === navigationId) ||
        (interaction.isButton() && interaction.customId === panelRefreshId))
    ) {
      await dispatch(interaction, {
        access: "member",
        updateMessage: true,
        async run(input, { language, status }) {
          if (
            !input.guild ||
            !(await management.panelAccess(input.guild, input.user.id))
          ) {
            await input.followUp({
              content: wording(language, "denied"),
              flags: MessageFlags.Ephemeral,
            });
            return;
          }
          await input.editReply(
            expandedPanel(
              language,
              input.isStringSelectMenu()
                ? (input.values[0] ?? "overview")
                : "status",
              status(),
            ),
          );
        },
      });
      return;
    }
    if (interaction.isChatInputCommand()) {
      await dispatch(
        interaction,
        commands.find(
          (command) => command.definition.name === interaction.commandName,
        ),
      );
    } else if (interaction.isButton()) {
      await dispatch(interaction, buttons.get(interaction.customId));
    } else if (interaction.isAnySelectMenu()) {
      await dispatch(interaction, selectMenus.get(interaction.customId));
    } else if (interaction.isModalSubmit()) {
      await dispatch(interaction, modals.get(interaction.customId));
    } else if (interaction.isRepliable()) {
      await dispatch(interaction, undefined);
    }
  };
}
