import { eq, inArray } from "drizzle-orm";
import {
  PermissionFlagsBits as P,
  type GuildMember,
  type Role,
} from "discord.js";
import { assignments } from "../db/management.js";
import { activeOwnership, type ManagementStore } from "../management/store.js";
import {
  roleAllowed,
  safeRole,
  type Capability,
} from "../management/policy.js";
import { roleDoesNotGrantChannelManagement } from "../management/roles.js";
import type { Language } from "../localization.js";
import { ui } from "../localization/workflows.js";

export async function roleDetails(
  store: ManagementStore,
  language: Language,
  actor: GuildMember,
  target: GuildMember | null,
  role: Role | null,
  bot: GuildMember | null,
  allowed: (value: Capability) => boolean,
) {
  const safeguards = await store.policies(actor.guild.id);
  const policy =
    role && safeguards.roles.find((item) => item.roleId === role.id);
  const protectedRole =
    !!role &&
    (safeguards.protectedRoles.has(role.id) ||
      role.managed ||
      role.guild.id === role.id ||
      !safeRole(role, true, false));
  const assignable = !!policy?.assignable && !protectedRole;
  const membership = !!target && !!role && target.roles.cache.has(role.id);
  const existing =
    target && role
      ? (
          await store.temporary(actor.guild.id, [
            eq(assignments.userId, target.id),
            eq(assignments.roleId, role.id),
            inArray(assignments.status, activeOwnership),
          ])
        ).length > 0
      : false;
  const manageable = !!(
    target &&
    role &&
    bot &&
    roleAllowed(
      actor,
      bot,
      target,
      role,
      safeguards.protectedRoles,
      assignable,
      protectedRole,
    ) &&
    (await roleDoesNotGrantChannelManagement(actor.guild, role))
  );
  const authorizesRole = (member: GuildMember) =>
    !!role &&
    member.permissions.has(P.ManageRoles) &&
    member.permissions.has(role.permissions) &&
    (member.id === actor.guild.ownerId ||
      member.roles.highest.comparePositionTo(role) > 0);
  const canTemp =
    manageable &&
    !!bot?.permissions.has(P.ViewAuditLog) &&
    allowed("temporary.write") &&
    !existing &&
    !membership;
  const canPermanent = manageable && allowed("roles.write") && !existing;
  const blocked = [
    ...(!canPermanent || membership ? ["add"] : []),
    ...(!canPermanent || !membership ? ["remove"] : []),
    ...(!canTemp ? ["temp"] : []),
    ...(!target || !allowed("roles.read")
      ? ["member-roles", "role-history"]
      : []),
    ...(!role || !allowed("roles.read") ? ["role-info"] : []),
  ];
  const explanation = [
    ...(role
      ? [
          ui(
            language,
            protectedRole
              ? "protected"
              : assignable
                ? "assignable"
                : "notAssignable",
          ),
        ]
      : []),
    ...(role && target
      ? [
          ui(language, membership ? "present" : "absent"),
          ui(language, manageable ? "canManage" : "cannotManage"),
        ]
      : []),
    ...(role && target && bot
      ? [
          ui(language, "operator") +
            " · " +
            ui(language, authorizesRole(actor) ? "yes" : "no") +
            "   |   " +
            ui(language, "bot") +
            " · " +
            ui(language, authorizesRole(bot) ? "yes" : "no"),
        ]
      : []),
    ...(!role || !target ? [ui(language, "choosePair")] : []),
    ...(existing ? [ui(language, "existingTemp")] : []),
    ...(manageable && !bot?.permissions.has(P.ViewAuditLog)
      ? [ui(language, "cannotVerify")]
      : []),
    ...(!allowed("roles.write") || !allowed("temporary.write")
      ? [ui(language, "missingAccess")]
      : []),
  ];
  return { blocked, explanation };
}
