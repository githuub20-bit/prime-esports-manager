import { and, eq } from "drizzle-orm";
import {
  AuditLogEvent,
  DiscordAPIError,
  PermissionFlagsBits as P,
  type Guild,
  type GuildMember,
  type Role,
} from "discord.js";
import type { Logger } from "pino";
import { assignments } from "../db/management.js";
import type { Language } from "../localization.js";
import { errorDetails } from "../logger.js";
import type { AuditWriter } from "./audit.js";
import type { NotifyPlayer } from "./notifications.js";
import { member, Rejection, requireCondition } from "./discord.js";
import { temporaryMaximum } from "./duration.js";
import { safeRole, targetAllowed } from "./policy.js";
import type { Assignment, ManagementStore, Operation } from "./store.js";
import type { roleEntities as roleAuthority } from "./roles.js";

type Policies = Awaited<ReturnType<ManagementStore["policies"]>>;

const discordReason = (assignment: Assignment) =>
  "Prime temporary assignment " + assignment.id;

async function ownsCurrentRole(guild: Guild, assignment: Assignment) {
  const logs = await guild.fetchAuditLogs({
    type: AuditLogEvent.MemberRoleUpdate,
    limit: 100,
  });
  const entry = logs.entries.find(
    (item) =>
      item.targetId === assignment.userId &&
      item.changes.some(
        (change) =>
          (change.key === "$add" || change.key === "$remove") &&
          Array.isArray(change.new) &&
          change.new.some(
            (value: { id?: string }) => value.id === assignment.roleId,
          ),
      ),
  );
  return (
    entry?.executorId === guild.client.user.id &&
    entry.reason === discordReason(assignment)
  );
}

export function createTemporaryRoles(
  store: ManagementStore,
  audit: AuditWriter,
  logger: Logger,
  roleEntities: typeof roleAuthority,
  notify?: NotifyPlayer,
) {
  async function assign(
    guild: Guild,
    actor: GuildMember,
    operation: Operation,
    {
      target,
      bot,
      role,
    }: { target: GuildMember; bot: GuildMember; role: Role },
  ) {
    requireCondition(bot.permissions.has(P.ViewAuditLog));
    const startsAt = new Date();
    const expiresAt = new Date(
      startsAt.getTime() + (operation.data.duration ?? 0) * 1000,
    );
    const assignment = await store.reserveTemporary({
      guildId: guild.id,
      userId: target.id,
      roleId: role.id,
      actorId: actor.id,
      reason: operation.reason,
      status: "pending",
      startsAt,
      expiresAt,
    });
    requireCondition(assignment, "conflict");
    try {
      const current = await member(guild, target.id);
      requireCondition(
        current && !current.roles.cache.has(role.id),
        "conflict",
      );
      await current.roles.add(role, discordReason(assignment));
      const updated = await store.updateTemporary(
        guild.id,
        assignment.id,
        "pending",
        { status: "active", result: "assigned" },
      );
      if (!updated) throw new Error("Assignment activation failed");
      return updated;
    } catch (error) {
      const definitive =
        error instanceof Rejection ||
        (error instanceof DiscordAPIError &&
          error.status >= 400 &&
          error.status < 500 &&
          error.status !== 429);
      await store.updateTemporary(guild.id, assignment.id, "pending", {
        status: definitive ? "failed" : "uncertain",
        result: "assignment-error",
      });
      throw error;
    }
  }

  async function removeOwned(guild: Guild, assignment: Assignment) {
    await guild.roles.fetch();
    const [target, bot, role, policies] = await Promise.all([
      member(guild, assignment.userId),
      member(guild, guild.client.user.id),
      guild.roles.fetch(assignment.roleId, { force: true }),
      store.policies(guild.id),
    ]);
    if (!target || !role || !target.roles.cache.has(assignment.roleId))
      return "already-absent";
    const policy = policies.roles.find((item) => item.roleId === role.id);
    requireCondition(
      bot &&
        bot.permissions.has([P.ManageRoles, P.ViewAuditLog]) &&
        bot.roles.highest.comparePositionTo(role) > 0 &&
        bot.roles.highest.comparePositionTo(target.roles.highest) > 0 &&
        target.id !== guild.ownerId &&
        target.id !== bot.id &&
        !target.permissions.has(P.Administrator) &&
        !target.roles.cache.some((item) =>
          policies.protectedRoles.has(item.id),
        ) &&
        safeRole(
          role,
          policy?.assignable === true,
          policies.protectedRoles.has(role.id),
        ),
    );
    requireCondition(await ownsCurrentRole(guild, assignment), "conflict");
    await target.roles.remove(role, "Prime temporary removal " + assignment.id);
    return "removed";
  }

  async function finish(
    guild: Guild,
    assignment: Assignment,
    actorId: string,
    reason: string,
    outcome: "expired" | "revoked",
    language: Language,
  ) {
    let status: string = outcome;
    let result: string;
    let retryAt: Date | null = null;
    const retries = assignment.retries + 1;
    try {
      result = await removeOwned(guild, assignment);
    } catch (error) {
      logger.warn(
        { ...errorDetails(error), assignmentId: assignment.id },
        "Temporary role removal failed",
      );
      const transient =
        !(error instanceof Rejection) &&
        (!(error instanceof DiscordAPIError) ||
          error.status === 429 ||
          error.status >= 500);
      status =
        outcome === "expired" && transient && retries < 5
          ? "active"
          : "uncertain";
      if (status === "active")
        retryAt = new Date(Date.now() + Math.min(300, 2 ** retries * 5) * 1000);
      result = transient
        ? "discord-unavailable"
        : "ownership-or-permission-unverified";
    }
    const updated = await store.updateTemporary(
      guild.id,
      assignment.id,
      "processing",
      {
        status,
        result,
        retries,
        retryAt,
        ...(status === "revoked"
          ? {
              revokedBy: actorId,
              revocationReason: reason,
              revokedAt: new Date(),
            }
          : {}),
      },
    );
    if (!updated) throw new Error("Assignment completion failed");
    if (status === "expired" && result === "removed")
      await notify?.(guild, {
        id: assignment.id,
        actorId,
        targetId: assignment.userId,
        kind: "temporary.expired",
        caseNumber: null,
        expiresAt: assignment.expiresAt,
        completedAt: updated.updatedAt,
        data: {
          relatedId: assignment.id,
          roleId: assignment.roleId,
          assignmentStartedAt: assignment.startsAt.getTime(),
        },
      });
    await audit(
      guild,
      {
        actorId,
        targetId: assignment.userId,
        category: "role-logs",
        action: "temporary." + outcome,
        reason,
        outcome: status,
        referenceId: assignment.id,
        state: {
          roleId: assignment.roleId,
          expiresAt: assignment.expiresAt.getTime(),
          result,
        },
      },
      language,
    );
    return updated;
  }

  return {
    assign,
    async change(
      guild: Guild,
      actor: GuildMember,
      operation: Operation,
      id: string,
      policies: Policies,
      language: Language,
    ) {
      const [assignment] = await store.temporary(guild.id, [
        eq(assignments.id, id),
      ]);
      requireCondition(
        assignment?.status === "active" &&
          assignment.expiresAt.getTime() > Date.now(),
        "conflict",
      );
      const [target, bot] = await Promise.all([
        member(guild, assignment.userId),
        member(guild, guild.client.user.id),
      ]);
      if (operation.kind !== "cancel") {
        const current = await roleEntities(
          guild,
          actor,
          assignment.userId,
          assignment.roleId,
          policies,
        );
        requireCondition(
          current.target.roles.cache.has(assignment.roleId),
          "conflict",
        );
      } else
        requireCondition(
          bot &&
            actor.permissions.has(P.ManageRoles) &&
            (target
              ? targetAllowed(actor, bot, target, policies.protectedRoles)
              : actor.id === guild.ownerId ||
                actor.permissions.has(P.Administrator)),
        );
      const unchanged = and(
        eq(assignments.updatedAt, assignment.updatedAt),
        eq(assignments.expiresAt, assignment.expiresAt),
      );
      if (operation.kind === "cancel") {
        const claimed = await store.updateTemporary(
          guild.id,
          id,
          "active",
          {
            status: "processing",
            result: "cancellation-claimed",
            revokedBy: actor.id,
            revocationReason: operation.reason,
          },
          unchanged,
        );
        requireCondition(claimed, "conflict");
        const cancelled = await finish(
          guild,
          claimed,
          actor.id,
          operation.reason,
          "revoked",
          language,
        );
        return { ...cancelled, previousExpiresAt: assignment.expiresAt };
      }
      const difference =
        (operation.data.duration ?? 0) *
        1000 *
        (operation.kind === "extend" ? 1 : -1);
      const expiresAt = new Date(assignment.expiresAt.getTime() + difference);
      requireCondition(
        expiresAt.getTime() > Date.now(),
        "temporaryWouldExpire",
      );
      requireCondition(
        expiresAt.getTime() <=
          assignment.startsAt.getTime() + temporaryMaximum * 1000,
        "temporaryTooLong",
      );
      const updated = await store.updateTemporary(
        guild.id,
        id,
        "active",
        { expiresAt, retryAt: null, retries: 0 },
        unchanged,
      );
      requireCondition(updated, "conflict");
      return { ...updated, previousExpiresAt: assignment.expiresAt };
    },
    async reconcile(guild: Guild) {
      const now = new Date();
      for (const stale of await store.recover(guild.id)) {
        try {
          const [target, role] = await Promise.all([
            member(guild, stale.userId),
            guild.roles.fetch(stale.roleId, { force: true }),
          ]);
          const present =
            !!target && !!role && target.roles.cache.has(stale.roleId);
          const cancellation = stale.result === "cancellation-claimed";
          const verified = present && (await ownsCurrentRole(guild, stale));
          const status =
            stale.status === "pending"
              ? !present
                ? "failed"
                : verified
                  ? "active"
                  : "uncertain"
              : !present
                ? cancellation
                  ? "revoked"
                  : "expired"
                : verified && !cancellation && stale.retries < 4
                  ? "active"
                  : "uncertain";
          const recovered = await store.updateTemporary(
            guild.id,
            stale.id,
            stale.status,
            {
              status,
              result: "reconciled",
              ...(status === "active" && stale.status === "processing"
                ? { retries: stale.retries + 1 }
                : {}),
              ...(status === "revoked" ? { revokedAt: new Date() } : {}),
            },
            eq(assignments.updatedAt, stale.updatedAt),
          );
          if (recovered)
            await audit(guild, {
              actorId: guild.client.user.id,
              targetId: stale.userId,
              category: "system-logs",
              action: "temporary.recovery",
              outcome: status,
              referenceId: stale.id,
            });
        } catch (error) {
          logger.warn(
            { ...errorDetails(error), assignmentId: stale.id },
            "Interrupted assignment could not be reconciled",
          );
          const retries = stale.retries + 1;
          await store.updateTemporary(
            guild.id,
            stale.id,
            stale.status,
            {
              retries,
              ...(retries >= 5
                ? { status: "uncertain", result: "recovery-exhausted" }
                : {}),
            },
            eq(assignments.updatedAt, stale.updatedAt),
          );
        }
      }
      for (const assignment of await store.due(guild.id, now)) {
        const claimed = await store.updateTemporary(
          guild.id,
          assignment.id,
          "active",
          { status: "processing", result: "expiration-claimed" },
          and(
            eq(assignments.updatedAt, assignment.updatedAt),
            eq(assignments.expiresAt, assignment.expiresAt),
            eq(assignments.retries, assignment.retries),
          ),
        );
        if (claimed)
          await finish(
            guild,
            claimed,
            guild.client.user.id,
            assignment.reason,
            "expired",
            "en",
          );
      }
    },
  };
}
