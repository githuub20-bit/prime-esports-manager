import { PermissionFlagsBits as P, PermissionsBitField } from "discord.js";
import { describe, expect, it } from "vitest";
import { authorize, canChangeMemberRole } from "../src/authorization.js";

const guild = { id: "guild", ownerId: "owner" };
function role(id: string, position: number, flags = 0n) {
  return {
    id,
    guild,
    position,
    managed: false,
    permissions: new PermissionsBitField(flags),
    comparePositionTo(other: { id: string }) {
      const ranks = new Map([
        ["bot-high", 10],
        ["actor-high", 8],
        ["target-high", 3],
        ["assignable", 4],
      ]);
      return position - (ranks.get(other.id) ?? position);
    },
  };
}

function fixture() {
  return {
    guild,
    actor: {
      id: "actor",
      guild,
      permissions: new PermissionsBitField(P.ManageRoles),
      roles: { highest: role("actor-high", 8) },
    },
    bot: {
      id: "bot",
      guild,
      permissions: new PermissionsBitField(P.ManageRoles),
      roles: { highest: role("bot-high", 10) },
    },
    target: {
      id: "target",
      guild,
      permissions: new PermissionsBitField(),
      roles: { highest: role("target-high", 3) },
    },
    role: role("assignable", 4),
  };
}

describe("interaction access", () => {
  it("requires the configured guild and actual member permissions", () => {
    expect(
      authorize(
        null,
        guild.id,
        new PermissionsBitField(P.Administrator),
        "manager",
      ),
    ).toBe("wrongGuild");
    expect(
      authorize(
        "other",
        guild.id,
        new PermissionsBitField(P.ManageGuild),
        "manager",
      ),
    ).toBe("wrongGuild");
    expect(authorize(guild.id, guild.id, null, "member")).toBe("forbidden");
  });

  it("lets members use general commands and requires Manage Server for the panel", () => {
    expect(
      authorize(guild.id, guild.id, new PermissionsBitField(), "member"),
    ).toBeNull();
    expect(
      authorize(
        guild.id,
        guild.id,
        new PermissionsBitField(P.ManageRoles),
        "manager",
      ),
    ).toBe("forbidden");
    expect(
      authorize(
        guild.id,
        guild.id,
        new PermissionsBitField(P.ManageGuild),
        "manager",
      ),
    ).toBeNull();
  });
});

describe("role hierarchy", () => {
  it("allows a role below the actor and bot for a lower-ranked member", () => {
    expect(canChangeMemberRole(fixture())).toBe(true);
  });

  it("blocks roles or targets at either authority's rank", () => {
    const input = fixture();
    expect(
      canChangeMemberRole({ ...input, role: input.actor.roles.highest }),
    ).toBe(false);
    expect(
      canChangeMemberRole({
        ...input,
        actor: { ...input.actor, id: guild.ownerId },
        role: input.bot.roles.highest,
      }),
    ).toBe(false);
    input.target.roles.highest = input.actor.roles.highest;
    expect(canChangeMemberRole(input)).toBe(false);
  });

  it("blocks cross-guild, managed, everyone, self and owner changes", () => {
    const input = fixture();
    expect(
      canChangeMemberRole({
        ...input,
        role: { ...input.role, guild: { ...guild, id: "other" } },
      }),
    ).toBe(false);
    expect(
      canChangeMemberRole({ ...input, role: { ...input.role, managed: true } }),
    ).toBe(false);
    expect(
      canChangeMemberRole({ ...input, role: { ...input.role, id: guild.id } }),
    ).toBe(false);
    expect(
      canChangeMemberRole({
        ...input,
        target: { ...input.target, id: input.actor.id },
      }),
    ).toBe(false);
    expect(
      canChangeMemberRole({
        ...input,
        target: { ...input.target, id: guild.ownerId },
      }),
    ).toBe(false);
  });

  it("blocks administrator roles, permissions outside either authority and missing Manage Roles", () => {
    const input = fixture();
    expect(
      canChangeMemberRole({
        ...input,
        role: role("assignable", 4, P.Administrator),
      }),
    ).toBe(false);
    expect(
      canChangeMemberRole({
        ...input,
        role: role("assignable", 4, P.BanMembers),
      }),
    ).toBe(false);
    input.actor.permissions = new PermissionsBitField();
    expect(canChangeMemberRole(input)).toBe(false);
    input.actor.permissions = new PermissionsBitField(P.ManageRoles);
    input.bot.permissions = new PermissionsBitField();
    expect(canChangeMemberRole(input)).toBe(false);
  });
});
