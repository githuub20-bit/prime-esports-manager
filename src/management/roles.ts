import { eq, inArray } from "drizzle-orm";
import {
  PermissionFlagsBits as P,
  type Guild,
  type GuildMember,
  type Role,
} from "discord.js";
import { assignments } from "../db/management.js";
import type { Logger } from "pino";
import { member, requireCondition } from "./discord.js";
import { roleAllowed } from "./policy.js";
import {
  activeOwnership,
  type ManagementStore,
  type Operation,
} from "./store.js";
import type { AuditWriter } from "./audit.js";
import type { NotifyPlayer } from "./notifications.js";
import { createTemporaryRoles } from "./temporary.js";

type Policies = Awaited<ReturnType<ManagementStore["policies"]>>;
export const roleSubject = (user: string, role: string) =>
  "role:" + user + ":" + role;
const reservedChannelPermissions =
  P.Administrator |
  P.ManageRoles |
  P.ManageChannels |
  P.ManageMessages |
  P.ManageThreads |
  P.ManageWebhooks |
  P.MentionEveryone |
  P.MuteMembers |
  P.DeafenMembers |
  P.MoveMembers;

export async function roleDoesNotGrantChannelManagement(
  guild: Guild,
  role: Role,
) {
  const channels = await guild.channels.fetch();
  return channels.every(
    (channel) =>
      !channel ||
      ((channel.permissionOverwrites.cache.get(role.id)?.allow.bitfield ?? 0n) &
        reservedChannelPermissions) ===
        0n,
  );
}

export async function roleEntities(
  guild: Guild,
  actor: GuildMember,
  targetId: string,
  roleId: string,
  policies: Policies,
) {
  await guild.roles.fetch();
  const [target, bot, role] = await Promise.all([
    member(guild, targetId),
    member(guild, guild.client.user.id),
    guild.roles.fetch(roleId, { force: true }),
  ]);
  const policy = policies.roles.find((item) => item.roleId === roleId);
  requireCondition(target && bot && role && role.guild.id === guild.id);
  requireCondition(
    roleAllowed(
      actor,
      bot,
      target,
      role,
      policies.protectedRoles,
      policy?.assignable === true,
      policy?.protected === true,
    ),
  );
  requireCondition(await roleDoesNotGrantChannelManagement(guild, role));
  return { target, bot, role };
}

export function createRoles(
  store: ManagementStore,
  audit: AuditWriter,
  logger: Logger,
  notify?: NotifyPlayer,
) {
  const temporary = createTemporaryRoles(
    store,
    audit,
    logger,
    roleEntities,
    notify,
  );
  async function assign(
    guild: Guild,
    actor: GuildMember,
    operation: Operation,
    roleId: string,
    policies: Policies,
  ) {
    const { target, bot, role } = await roleEntities(
      guild,
      actor,
      operation.targetId,
      roleId,
      policies,
    );
    const existing = await store.temporary(guild.id, [
      eq(assignments.userId, target.id),
      eq(assignments.roleId, role.id),
      inArray(assignments.status, activeOwnership),
    ]);
    requireCondition(existing.length === 0, "conflict");
    if (operation.kind === "remove") {
      requireCondition(target.roles.cache.has(role.id), "conflict");
      await target.roles.remove(role, operation.reason);
      return undefined;
    }
    requireCondition(!target.roles.cache.has(role.id), "conflict");
    if (operation.kind === "add") {
      await target.roles.add(role, operation.reason);
      return undefined;
    }
    return temporary.assign(guild, actor, operation, { target, bot, role });
  }
  return { ...temporary, assign };
}
