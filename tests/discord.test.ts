import {
  MessageFlags,
  PermissionFlagsBits,
  PermissionsBitField,
  type Interaction,
} from "discord.js";
import { describe, expect, it, vi } from "vitest";
import { panelRefreshId, panelViewId } from "../src/discord/panel.js";
import { createInteractionRouter } from "../src/discord/router.js";
import { commands } from "../src/discord/routes.js";
import { createLogger } from "../src/logger.js";
import type { ManagerPanel } from "../src/panel/service.js";

const guildId = "100000000000000002";

function setup({
  guild = guildId,
  permissions = 0n,
  button = false,
  select = false,
  id = panelRefreshId,
} = {}) {
  const interaction = {
    guildId: guild,
    id: "interaction",
    user: { id: "member" },
    locale: "ru",
    memberPermissions: new PermissionsBitField(permissions),
    customId: id,
    values: ["status"],
    isChatInputCommand: () => false,
    isButton: () => button,
    isAnySelectMenu: () => select,
    isStringSelectMenu: () => select,
    isModalSubmit: () => !button && !select,
    isMessageComponent: () => button || select,
    deferUpdate: vi.fn().mockResolvedValue(undefined),
    editReply: vi.fn().mockResolvedValue(undefined),
    reply: vi.fn().mockResolvedValue(undefined),
  };
  const getLanguage = vi.fn().mockResolvedValue("en");
  const route = createInteractionRouter({
    guildId,
    getLanguage,
    setLanguage: vi.fn(),
    logger: createLogger("silent"),
    status: () => ({ gateway: true, database: true }),
  });
  return {
    interaction,
    getLanguage,
    run: () => route(interaction as unknown as Interaction),
  };
}

describe("Discord registration and routing", () => {
  it.each([
    ["ann-go-send", false],
    ["ann-go-embed", false],
    ["ann-open-content", true],
    ["ann-open-body", true],
  ] as const)(
    "routes %s with the correct initial acknowledgement",
    async (action, modal) => {
      const interact = vi.fn(async () => undefined);
      const getLanguage = vi.fn(async () => "az");
      const route = createInteractionRouter({
        guildId,
        getLanguage,
        setLanguage: vi.fn(),
        panel: { open: vi.fn(), interact } as ManagerPanel,
        logger: createLogger("silent"),
        status: () => ({ gateway: true, database: true }),
      });
      const { interaction } = setup({
        button: true,
        id: "prime-panel:session:" + action + ":1",
      });
      await route(interaction as unknown as Interaction);
      expect(interact).toHaveBeenCalledOnce();
      expect(interaction.deferUpdate).toHaveBeenCalledTimes(modal ? 0 : 1);
      expect(getLanguage).toHaveBeenCalledTimes(modal ? 0 : 1);
      expect(interaction.reply).not.toHaveBeenCalled();
    },
  );
  it("serializes all four command definitions with Russian descriptions", () => {
    const definitions = commands.map((command) => command.definition.toJSON());
    expect(definitions.map((definition) => definition.name)).toEqual([
      "manager",
      "help",
      "status",
      "language",
    ]);
    expect(
      definitions.every(
        (definition) => definition.description_localizations?.ru,
      ),
    ).toBe(true);
    expect(definitions[0]?.default_member_permissions).toBeUndefined();
  });

  it("rechecks authorization on a panel click before any database lookup", async () => {
    const denied = setup({ button: true });
    await denied.run();
    expect(denied.interaction.reply).toHaveBeenCalledWith({
      content: "У вас нет прав для выполнения этого действия.",
      flags: MessageFlags.Ephemeral,
    });
    expect(denied.getLanguage).not.toHaveBeenCalled();
    expect(denied.interaction.deferUpdate).not.toHaveBeenCalled();
  });

  it("rejects other guilds and unknown modal submissions", async () => {
    const wrongGuild = setup({
      button: true,
      guild: "other",
      permissions: PermissionFlagsBits.ManageGuild,
    });
    const unknown = setup({ id: "unregistered-modal" });
    await wrongGuild.run();
    await unknown.run();
    for (const test of [wrongGuild, unknown]) {
      expect(test.interaction.reply).toHaveBeenCalledWith(
        expect.objectContaining({ flags: MessageFlags.Ephemeral }),
      );
      expect(test.getLanguage).not.toHaveBeenCalled();
    }
  });

  it.each([{ button: true }, { select: true, id: panelViewId }])(
    "updates the authorized user's ephemeral panel with live service state",
    async (component) => {
      const test = setup({
        ...component,
        permissions: PermissionFlagsBits.ManageGuild,
      });
      await test.run();
      expect(test.interaction.deferUpdate).toHaveBeenCalledOnce();
      const panel = test.interaction.editReply.mock.calls[0]?.[0];
      expect(panel.embeds[0].toJSON().fields).toEqual([
        { name: "Discord Gateway", value: "Connected", inline: true },
        { name: "PostgreSQL", value: "Connected", inline: true },
      ]);
      expect(panel.components).toHaveLength(2);
    },
  );
});
