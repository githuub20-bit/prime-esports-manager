import {
  Collection,
  EmbedBuilder,
  PermissionFlagsBits,
  PermissionsBitField,
  type Guild,
  type Role,
  type GuildMember,
} from "discord.js";
import { describe, expect, it, vi } from "vitest";
import { renderLog, eventColor } from "../src/logging/render.js";
import { logCategories } from "../src/logging/events.js";
import { ui, workflow } from "../src/localization/workflows.js";
import { t } from "../src/localization/suite.js";
import { panelLayout } from "../src/panel/presentation.js";
import { createSessions } from "../src/panel/session.js";
import {
  temporaryDuration,
  validateTemporaryDuration,
} from "../src/panel/actions.js";
import { roleDetails } from "../src/panel/role-details.js";
import type { ManagementStore } from "../src/management/store.js";

const id = "100000000000000001";
const actorId = "100000000000000002";
const targetId = "100000000000000003";
const roleId = "100000000000000004";
const channelId = "100000000000000005";
const botId = "100000000000000006";
const languages = ["az", "en", "ru"] as const;

function guildFixture() {
  const guild = { id, name: "Prime Test", ownerId: actorId } as Guild;
  const role = {
    id: roleId,
    name: "Players",
    guild,
    managed: false,
    permissions: new PermissionsBitField(),
  } as Role;
  const person = (userId: string, username: string, displayName: string) =>
    ({
      id: userId,
      guild,
      displayName,
      user: { id: userId, username },
      permissions: new PermissionsBitField(),
      displayAvatarURL: () => "https://example.test/avatar.png",
      roles: { cache: new Collection() },
    }) as unknown as GuildMember;
  const actor = person(actorId, "staff", "Staff");
  const target = person(targetId, "player", "Player Nick");
  const channel = { id: channelId, guildId: id, name: "arena" };
  Object.assign(guild, {
    roles: {
      cache: new Collection([[roleId, role]]),
      fetch: vi.fn().mockResolvedValue(null),
    },
    members: {
      cache: new Collection([
        [actorId, actor],
        [targetId, target],
      ]),
      fetch: vi.fn().mockResolvedValue(null),
    },
    channels: { fetch: vi.fn().mockResolvedValue(channel) },
  });
  return { guild, actor, target, role, channel };
}

describe("manager workflow presentation", () => {
  it.each(languages)(
    "preserves valid default values and labels every role action in %s",
    (language) => {
      const session = createSessions().open(id, actorId);
      session.view = "role";
      session.target = targetId;
      session.role = roleId;
      const data = panelLayout(
        language,
        session,
        new EmbedBuilder().setTitle("Test"),
        false,
        false,
        true,
        undefined,
        { member: targetId, role: roleId, blocked: ["remove"] },
      );
      expect(data.components).toHaveLength(5);
      const items = data.components.flatMap((row) => row.toJSON().components);
      expect(items).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            type: 5,
            default_values: [{ id: targetId, type: "user" }],
          }),
          expect.objectContaining({
            type: 6,
            default_values: [{ id: roleId, type: "role" }],
          }),
          expect.objectContaining({
            type: 2,
            label: ui(language, "add"),
            style: 3,
            disabled: false,
          }),
          expect.objectContaining({
            type: 2,
            label: ui(language, "remove"),
            style: 4,
            disabled: true,
          }),
          ...(["temp", "memberRoles", "roleInfo", "roleHistory"] as const).map(
            (key) => expect.objectContaining({ label: ui(language, key) }),
          ),
        ]),
      );
      const stale = panelLayout(
        language,
        session,
        new EmbedBuilder().setTitle("Test"),
        false,
        false,
        true,
        undefined,
        { member: null, role: null, blocked: ["add", "remove", "temp"] },
      );
      for (const item of stale.components
        .flatMap((row) => row.toJSON().components)
        .filter((item) => item.type === 5 || item.type === 6)) {
        expect(item).not.toHaveProperty("default_values");
      }
      expect(session.target).toBe(targetId);
      expect(session.role).toBe(roleId);
    },
  );

  it("preserves the moderation channel and operation and keeps the temporary workflow within Discord limits", () => {
    const session = createSessions().open(id, actorId);
    session.view = "moderate";
    session.operation = "purge";
    const items = panelLayout(
      "az",
      session,
      new EmbedBuilder().setTitle("Test"),
      false,
      false,
      true,
      channelId,
    ).components.flatMap((row) => row.toJSON().components);
    expect(items).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          type: 8,
          default_values: [{ id: channelId, type: "channel" }],
        }),
        expect.objectContaining({
          type: 3,
          options: expect.arrayContaining([
            { label: ui("az", "purge"), value: "purge", default: true },
          ]),
        }),
      ]),
    );
    session.view = "temporary";
    session.assignment = "10000000-0000-0000-0000-000000000001";
    session.page = 1;
    const temp = panelLayout(
      "az",
      session,
      new EmbedBuilder().setTitle("Test"),
      true,
      false,
      true,
      undefined,
      { assignments: [{ id: session.assignment, label: "Member · Role" }] },
    );
    expect(temp.components).toHaveLength(5);
    expect(temp.components.flatMap((row) => row.toJSON().components)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          type: 3,
          options: [
            {
              label: "Member · Role",
              value: session.assignment,
              default: true,
            },
          ],
        }),
        expect.objectContaining({ label: ui("az", "cancel") }),
      ]),
    );
  });

  it.each([
    ["60", "s", "60s"],
    ["2592000", "s", "2592000s"],
    ["2592001", "s", null],
    ["59", "s", null],
    ["30", "m", "30m"],
    ["2", "h", "2h"],
    ["5", "d", "5d"],
    ["2", "w", "2w"],
    ["5", "x", null],
    ["0", "m", null],
    ["-1", "d", null],
    ["5", "w", null],
    ["1.5", "h", null],
  ])("validates a whole duration %s%s", (amount, unit, expected) =>
    expect(temporaryDuration(amount!, unit!)).toBe(expected),
  );

  it.each(["en", "ru", "az"] as const)(
    "provides specific temporary duration feedback in %s",
    (language) => {
      for (const [amount, unit, error] of [
        ["5", "", "durationUnitRequired"],
        ["1.5", "m", "durationWholeNumber"],
        ["31", "d", "durationOutOfRange"],
      ] as const) {
        expect(validateTemporaryDuration(amount, unit)).toEqual({ error });
        expect(ui(language, error)).toBeTruthy();
      }
      expect(ui(language, "durationHelp").length).toBeLessThanOrEqual(100);
    },
  );

  it("disables protected or non-allowlisted roles without granting access to users lacking capability", async () => {
    const { actor, target, role, guild } = guildFixture();
    const manage = new PermissionsBitField(
      PermissionFlagsBits.ManageRoles | PermissionFlagsBits.ViewAuditLog,
    );
    const ranked = (member: GuildMember, score: number) =>
      Object.assign(member, {
        permissions: manage,
        roles: {
          cache: new Collection(),
          highest: { ...role, comparePositionTo: () => score },
        },
      });
    ranked(actor, 1);
    ranked(target, -1);
    const bot = ranked({ ...target, id: botId } as GuildMember, 1);
    vi.mocked(guild.channels.fetch).mockResolvedValue(new Collection());
    const policies = vi.fn().mockResolvedValue({
      staff: [],
      roles: [{ roleId, assignable: true, protected: false }],
      protectedRoles: new Set([roleId]),
    });
    const store = {
      policies,
      temporary: vi.fn().mockResolvedValue([]),
    } as unknown as ManagementStore;
    expect(
      (await roleDetails(store, "en", actor, target, role, bot, () => true))
        .blocked,
    ).toEqual(expect.arrayContaining(["add", "remove", "temp"]));
    policies.mockResolvedValue({
      staff: [],
      roles: [{ roleId, assignable: true, protected: false }],
      protectedRoles: new Set(),
    });
    expect(
      (await roleDetails(store, "en", actor, target, role, bot, () => false))
        .blocked,
    ).toEqual(expect.arrayContaining(["add", "remove", "temp", "role-info"]));
    expect(
      (await roleDetails(store, "en", actor, target, role, bot, () => true))
        .blocked,
    ).not.toContain("add");
  });
});

describe("professional log rendering", () => {
  it.each(languages)(
    "renders names, semantic state and readable metadata across all log categories in %s",
    async (language) => {
      const { guild } = guildFixture();
      const actions = [
        "join",
        "roleAdd",
        "warn",
        "messageEdit",
        "voiceSwitch",
        "channelUpdate",
        "guildUpdate",
        "command",
        "gatewayReady",
        "verificationTest",
        "announcement.text",
      ];
      for (const [index, category] of logCategories.entries()) {
        const action = actions[index]!;
        const event = await renderLog(guild, language, {
          action,
          category,
          actorId,
          targetId,
          createdAt: new Date(0),
          eventKey: "audit:sample",
          before: { serverMute: false },
          after: { roles: roleId, channelId, privateFixture: "secret text" },
          state: { caseNumber: "7" },
        });
        const dto = event.toJSON();
        const text = dto.fields!.map((field) => field.value).join("\n");
        expect(dto.color).toBe(eventColor(action));
        expect(dto.title).toBeTruthy();
        expect(text).toContain("Staff");
        expect(text).toContain("<@" + actorId + ">");
        expect(text).toContain("Players");
        expect(text).toContain("#arena");
        expect(text).toContain("#7");
        expect(text).not.toMatch(/privateFixture|secret text|\{"roles"/);
      }
      expect(
        Object.values(workflow).every(
          (entry) => entry.length === 3 && entry.every(Boolean),
        ),
      ).toBe(true);
    },
  );
  it("does not fabricate an unknown actor or a deleted role", async () => {
    const { guild } = guildFixture();
    const embed = await renderLog(guild, "az", {
      action: "roleDelete",
      category: "role-logs",
      targetId: "100000000000000009",
      createdAt: new Date(0),
    });
    const text = embed
      .toJSON()
      .fields!.map((field) => field.value)
      .join("\n");
    expect(text).toContain(t("az", "auditUnknown"));
    expect(text).toContain(ui("az", "unavailableRole"));
    expect(text).not.toContain("100000000000000009");
    expect(eventColor("roleRemove")).toBe(0xb73342);
    expect(eventColor("roleAdd")).toBe(0x15856d);
    expect(eventColor("warn")).toBe(0xd48b24);
    expect(eventColor("temporary.expired")).toBe(0x707a89);
  });
});
