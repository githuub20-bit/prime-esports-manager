import { PermissionFlagsBits, type PermissionsBitField } from "discord.js";

export type Access = "member" | "manager";

export function authorize(
  guildId: string | null,
  testGuildId: string,
  permissions: Readonly<PermissionsBitField> | null,
  access: Access,
): "wrongGuild" | "forbidden" | null {
  if (guildId !== testGuildId) return "wrongGuild";
  if (
    !permissions ||
    (access === "manager" && !permissions.has(PermissionFlagsBits.ManageGuild))
  ) {
    return "forbidden";
  }
  return null;
}

interface RankedRole {
  readonly id: string;
  readonly guild: { readonly id: string };
  readonly managed: boolean;
  readonly permissions: Readonly<PermissionsBitField>;
}

interface RoleAuthority<R extends RankedRole> {
  readonly id: string;
  readonly guild: { readonly id: string };
  readonly permissions: Readonly<PermissionsBitField>;
  readonly roles: {
    readonly highest: R & { comparePositionTo(role: R): number };
  };
}

interface RoleChange<R extends RankedRole> {
  readonly guild: { readonly id: string; readonly ownerId: string };
  readonly actor: RoleAuthority<R>;
  readonly bot: RoleAuthority<R>;
  readonly target: RoleAuthority<R>;
  readonly role: R;
}

export function canChangeMemberRole<R extends RankedRole>({
  guild,
  actor,
  bot,
  target,
  role,
}: RoleChange<R>): boolean {
  const owner = actor.id === guild.ownerId;
  if (
    [actor, bot, target, role].some((entry) => entry.guild.id !== guild.id) ||
    role.id === guild.id ||
    role.managed ||
    target.id === guild.ownerId ||
    target.id === bot.id ||
    target.id === actor.id
  )
    return false;

  if (
    !actor.permissions.has(PermissionFlagsBits.ManageRoles) ||
    !bot.permissions.has(PermissionFlagsBits.ManageRoles) ||
    role.permissions.has(PermissionFlagsBits.Administrator, false) ||
    !actor.permissions.has(role.permissions) ||
    !bot.permissions.has(role.permissions)
  )
    return false;

  const targetHighest = target.roles.highest;
  // Discord breaks ties by role ID. Use its comparison implementation for both checks.
  return (
    bot.roles.highest.comparePositionTo(role) > 0 &&
    bot.roles.highest.comparePositionTo(targetHighest) > 0 &&
    (owner ||
      (actor.roles.highest.comparePositionTo(role) > 0 &&
        actor.roles.highest.comparePositionTo(targetHighest) > 0))
  );
}
