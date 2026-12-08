import {
  PermissionFlagsBits as P,
  type GuildMember,
  type Role,
} from "discord.js";
import { canChangeMemberRole } from "../authorization.js";

export const announcementCapabilities = [
  "announcement.history",
  "announcement.publish",
  "announcement.embed",
  "announcement.edit",
  "announcement.delete",
  "announcement.templates",
  "announcement.settings",
  "announcement.mentions",
] as const;
export const capabilities = [
  "roles.read",
  "roles.write",
  "temporary.read",
  "temporary.write",
  "moderation.read",
  "moderation.member",
  "moderation.channel",
  "channels.read",
  "channels.manage",
  "audit.read",
  "configure",
  ...announcementCapabilities,
  "automod.view",
  "automod.history",
  "automod.evidence",
  "automod.review",
  "automod.simulate",
  "automod.words",
  "automod.language",
  "automod.rules",
  "automod.exemptions",
  "automod.punishment",
  "automod.logs",
  "automod.mode",
  "verification.view",
  "verification.search",
  "verification.history",
  "verification.nickname",
  "verification.recover",
  "verification.restrict",
  "verification.reset",
  "verification.logs",
  "verification.settings",
] as const;
export type Capability = (typeof capabilities)[number];
export type Policy = { roleId: string; capability: string; allowed: boolean };
export const nativePermissions = {
  warn: P.ModerateMembers,
  timeout: P.ModerateMembers,
  untimeout: P.ModerateMembers,
  kick: P.KickMembers,
  ban: P.BanMembers,
  unban: P.BanMembers,
  purge: P.ManageMessages,
  slowmode: P.ManageChannels,
  lock: P.ManageRoles,
  unlock: P.ManageRoles,
};
const dangerous =
  P.Administrator |
  P.ManageGuild |
  P.ManageRoles |
  P.ManageChannels |
  P.ManageMessages |
  P.ModerateMembers |
  P.KickMembers |
  P.BanMembers |
  P.ManageWebhooks |
  P.ManageNicknames |
  P.ManageEvents |
  P.ManageThreads |
  P.MentionEveryone |
  P.MuteMembers |
  P.DeafenMembers |
  P.MoveMembers |
  P.ManageGuildExpressions |
  P.ViewAuditLog |
  P.ViewGuildInsights;

export function permitted(
  owner: boolean,
  administrator: boolean,
  roles: ReadonlySet<string>,
  policies: Policy[],
  capability: Capability,
) {
  if (owner) return true;
  if (capability === "configure") return administrator;
  const matching = policies.filter(
    (p) => roles.has(p.roleId) && p.capability === capability,
  );
  return (
    !matching.some((p) => !p.allowed) &&
    (administrator || matching.some((p) => p.allowed))
  );
}

export function protectedMember(
  member: GuildMember,
  staffIds: ReadonlySet<string>,
) {
  return (
    member.permissions.has(P.Administrator) ||
    member.roles.cache.some((role) => staffIds.has(role.id))
  );
}

export function targetAllowed(
  actor: GuildMember,
  bot: GuildMember,
  target: GuildMember,
  staffIds: ReadonlySet<string>,
) {
  const owner = actor.guild.ownerId;
  return (
    actor.guild.id === bot.guild.id &&
    actor.guild.id === target.guild.id &&
    target.id !== owner &&
    target.id !== actor.id &&
    target.id !== bot.id &&
    !protectedMember(target, staffIds) &&
    bot.roles.highest.comparePositionTo(target.roles.highest) > 0 &&
    (actor.id === owner ||
      actor.roles.highest.comparePositionTo(target.roles.highest) > 0)
  );
}

export function safeRole(
  role: Role,
  eligible: boolean,
  protectedRole: boolean,
) {
  return (
    eligible &&
    !protectedRole &&
    !role.managed &&
    role.id !== role.guild.id &&
    (role.permissions.bitfield & dangerous) === 0n
  );
}

export function roleAllowed(
  actor: GuildMember,
  bot: GuildMember,
  target: GuildMember,
  role: Role,
  staffIds: ReadonlySet<string>,
  eligible: boolean,
  protectedRole: boolean,
) {
  return (
    targetAllowed(actor, bot, target, staffIds) &&
    safeRole(role, eligible, protectedRole || staffIds.has(role.id)) &&
    canChangeMemberRole<Role>({ guild: actor.guild, actor, bot, target, role })
  );
}
