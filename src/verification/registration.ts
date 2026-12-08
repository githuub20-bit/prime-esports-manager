import { randomBytes } from "node:crypto";
import { and, eq, inArray } from "drizzle-orm";
import {
  PermissionFlagsBits as P,
  type Guild,
  type GuildMember,
} from "discord.js";
import {
  auditEvents,
  logDestinations,
  operations,
  staffPolicies,
} from "../db/management.js";
import {
  authorizeStaff,
  destinationChannel,
  member,
  privateModerationDestination,
  requireCondition,
  safeUserText,
} from "../management/discord.js";
import { safeRole, type Capability } from "../management/policy.js";
import type { ManagementStore } from "../management/store.js";
import type { Entrance } from "./entrance.js";
import {
  normalizeNickname,
  registrationStore,
  type Registration,
} from "./registration-store.js";
import type { Language } from "../localization.js";

export interface VerificationActor {
  readonly guildId: string;
  readonly userId: string;
}
type StaffChange = "nickname" | "restrict" | "recover" | "reset";
const caps: Record<StaffChange, Capability> = {
  nickname: "verification.nickname",
  restrict: "verification.restrict",
  recover: "verification.recover",
  reset: "verification.reset",
};
const privateCopy = {
  en: {
    success:
      "Registration complete. Your Discord nickname is now **%s** and you have access to the eSports server. Contact staff if your game nickname changes.",
    correction: "Staff updated your registered game nickname to **%s**.",
  },
  ru: {
    success:
      "Регистрация завершена. Ваш ник в Discord: **%s**. Доступ к серверу открыт. Если игровой ник изменится, обратитесь к сотрудникам.",
    correction:
      "Сотрудники изменили ваш зарегистрированный игровой ник на **%s**.",
  },
  az: {
    success:
      "Qeydiyyat tamamlandı. Discord ləqəbiniz **%s** oldu və eSports serverinə giriş açıldı. Oyun ləqəbiniz dəyişərsə, heyətə müraciət edin.",
    correction: "Heyət qeydiyyatdakı oyun ləqəbinizi **%s** olaraq yenilədi.",
  },
};
export function createRegistration(
  store: ManagementStore,
  guildId: string,
  getEntrance: Entrance["get"],
  getLanguage: (
    guildId: string,
    userId: string,
  ) => Promise<Language | undefined>,
  logFailure: () => void,
) {
  const repo = registrationStore(store, guildId);
  const busy = new Set<string>();
  const confirmations = new Map<
    string,
    {
      actor: string;
      user: string;
      action: StaffChange;
      reason: string;
      updated: Date;
      expires: number;
      nickname?: string;
    }
  >();
  async function exclusive<T>(id: string, work: () => Promise<T>) {
    if (busy.has(id) || busy.size >= 20) return;
    busy.add(id);
    try {
      return await work();
    } finally {
      busy.delete(id);
    }
  }
  async function authorize(
    guild: Guild,
    actor: VerificationActor,
    capability: Capability,
  ) {
    requireCondition(guild.id === guildId && actor.guildId === guildId);
    return authorizeStaff(
      guild,
      actor.userId,
      (await store.policies(guildId)).staff,
      capability,
    );
  }
  async function blocked(guild: Guild, target: GuildMember) {
    if (
      target.user.bot ||
      target.id === guild.ownerId ||
      target.permissions.has(P.Administrator) ||
      target.isCommunicationDisabled()
    )
      return true;
    const [active] = await store.db
      .select({ id: operations.id })
      .from(operations)
      .where(
        and(
          eq(operations.guildId, guild.id),
          eq(operations.targetId, target.id),
          inArray(operations.kind, ["ban", "kick"]),
          inArray(operations.status, ["running", "uncertain"]),
        ),
      )
      .limit(1);
    return !!active;
  }
  async function notify(
    target: GuildMember,
    key: "success" | "correction",
    nickname: string,
  ) {
    const locale = await getLanguage(guildId, target.id).catch(() => undefined);
    const localized = privateCopy[locale ?? "en"];
    await target
      .send({
        embeds: [
          {
            color: 0x238a56,
            author: { name: "Prime Tanki eSports" },
            description: localized[key].replace(
              "%s",
              nickname.replaceAll("_", "\\_"),
            ),
          },
        ],
        allowedMentions: { parse: [] },
      })
      .catch(logFailure);
  }
  async function synchronize(
    guild: Guild,
    row: Registration,
    target?: GuildMember,
  ) {
    if (guild.id !== guildId || !row.retryAt) return;
    const bot = guild.members.me;
    const config = await getEntrance(guild.id);
    let failure = "role-failed";
    const revoke = row.status === "restricted" || row.status === "reset";
    try {
      target ??= (await member(guild, row.userId)) ?? undefined;
      if (!target) {
        await repo.update(row, { retryAt: null }, guild.client.user.id);
        return;
      }
      requireCondition(target.id === row.userId && target.guild.id === guildId);
      const role =
        config.verified &&
        (await guild.roles.fetch(config.verified, { force: true }));
      requireCondition(
        role &&
          bot &&
          (revoke ||
            (role.id !== config.testRole &&
              role.id !== config.unverified &&
              safeRole(role, true, false))) &&
          bot.permissions.has(P.ManageRoles) &&
          bot.roles.highest.comparePositionTo(role) > 0 &&
          bot.roles.highest.comparePositionTo(target.roles.highest) > 0,
      );
      if (revoke) {
        if (target.roles.cache.has(role.id))
          await target.roles.remove(role, "Verification access revoked");
        await repo.update(row, { retryAt: null }, bot.id, "access-removed");
        return;
      }
      if (!(await repo.enabled()) || (await blocked(guild, target))) {
        await repo.update(
          row,
          { retryAt: new Date(Date.now() + 5 * 60_000) },
          bot.id,
        );
        return;
      }
      // A correction on an existing registration never restores a missing staff-managed role.
      if (row.status === "verified" && !target.roles.cache.has(role.id)) {
        await repo.update(
          row,
          { status: "restricted", retryAt: null },
          bot.id,
          "restrict",
        );
        return;
      }
      failure = "nickname-failed";
      requireCondition(
        bot.permissions.has(P.ManageNicknames) && target.manageable,
      );
      if (target.nickname !== row.nickname)
        await target.setNickname(row.nickname, "Prime eSports registration");
      failure = "role-failed";
      const latest = await repo.get(row.userId);
      requireCondition(
        latest?.updatedAt.getTime() === row.updatedAt.getTime() &&
          (await repo.enabled()) &&
          !(await blocked(guild, target)),
      );
      if (!target.roles.cache.has(role.id))
        await target.roles.add(role, "Prime eSports registration");
      const updated = await repo.update(
        row,
        {
          status: "verified",
          retryAt: null,
          joinedAt: target.joinedAt,
          username: target.user.username,
        },
        bot.id,
        row.status === "pending" ? "verified" : undefined,
      );
      if (updated && row.status === "pending")
        await notify(target, "success", row.nickname);
    } catch {
      await repo.update(
        row,
        { retryAt: new Date(Date.now() + 5 * 60_000) },
        guild.client.user.id,
        failure,
      );
    }
  }
  return {
    repo,
    authorize,
    async submit(guild: Guild, key: string, id: string, nickname: string) {
      if (guild.id !== guildId || !(await repo.enabled())) return "disabled";
      return (
        (await exclusive(id, async () => {
          const target = await member(guild, id);
          if (
            !target?.joinedAt ||
            (await blocked(guild, target)) ||
            (await repo.recentCount(id)) >= 5
          )
            return "unavailable";
          const result = await repo.register(
            key,
            { userId: id, username: target.user.username },
            { nickname, source: "self_reported" },
            target.joinedAt,
          );
          if (result !== "created") return result;
          const row = await repo.get(id);
          if (!row) return "unavailable";
          await synchronize(guild, row, target);
          return (await repo.get(id))?.status === "verified"
            ? "success"
            : "pending";
        })) ?? "unavailable"
      );
    },
    async rejoin(guild: Guild, target: GuildMember) {
      if (guild.id !== guildId || !(await repo.enabled())) return;
      await exclusive(target.id, async () => {
        const row = await repo.get(target.id);
        if (
          !row ||
          !target.joinedAt ||
          ["reset", "restricted"].includes(row.status) ||
          (await blocked(guild, target))
        )
          return;
        // A missed departure is ambiguous. An observed leave prevents
        // a role removal that occurred while offline from being undone.
        if (row.joinedAt) return;
        const pending = await repo.update(
          row,
          { status: "pending", retryAt: new Date(), joinedAt: target.joinedAt },
          guild.client.user.id,
          "rejoin",
        );
        if (pending) await synchronize(guild, pending, target);
      });
    },
    async removedRole(before: GuildMember, after: GuildMember) {
      if (after.guild.id !== guildId) return;
      const id = (await getEntrance(guildId)).verified;
      if (!id || !before.roles.cache.has(id) || after.roles.cache.has(id))
        return;
      const row = await repo.get(after.id);
      if (row && ["verified", "pending"].includes(row.status)) {
        await repo.update(
          row,
          { status: "restricted", retryAt: null },
          after.client.user.id,
          "restrict",
        );
      }
    },
    async departed(
      target: Pick<GuildMember, "guild" | "id"> & {
        partial?: boolean;
        roles?: GuildMember["roles"];
      },
    ) {
      const { guild, id } = target;
      if (guild.id !== guildId) return;
      const row = await repo.get(id);
      if (!row || (!row.joinedAt && !row.retryAt)) return;
      const roleId = (await getEntrance(guildId)).verified;
      const clean =
        roleId && !target.partial && target.roles?.cache.has(roleId);
      const restricted = row.status === "verified" && !clean;
      await repo.update(
        row,
        {
          joinedAt: null,
          retryAt: null,
          ...(restricted ? { status: "restricted" } : {}),
        },
        guild.client.user.id,
        restricted ? "restrict" : undefined,
      );
    },
    async worker(guild: Guild) {
      await repo.cleanup();
      for (const entry of await repo.due())
        await exclusive(entry.userId, async () => {
          const latest = await repo.get(entry.userId);
          if (latest) await synchronize(guild, latest);
        });
    },
    async inspect(
      guild: Guild,
      actor: VerificationActor,
      query: string | undefined,
      page: number,
    ) {
      await authorize(
        guild,
        actor,
        query ? "verification.search" : "verification.view",
      );
      const exact = query?.trim().replace(/^@/, "");
      const rows = await repo.list(page, exact);
      if (!exact || rows.length) return rows;
      const candidates = await guild.members.search({
        query: exact,
        limit: 15,
      });
      const matching = candidates.filter(
        (candidate) =>
          candidate.user.username.toLowerCase() === exact.toLowerCase(),
      );
      const result = await Promise.all([...matching.keys()].map(repo.get));
      return result.filter(
        (row): row is Registration => !!row && row.status !== "reset",
      );
    },
    async queue(
      guild: Guild,
      actor: VerificationActor,
      page: number,
      status: "restricted" | "pending",
    ) {
      await authorize(
        guild,
        actor,
        status === "restricted"
          ? "verification.restrict"
          : "verification.recover",
      );
      return repo.list(page, undefined, status);
    },
    async history(
      guild: Guild,
      actor: VerificationActor,
      page: number,
      id?: string,
      logs = false,
    ) {
      await authorize(
        guild,
        actor,
        logs ? "verification.logs" : "verification.history",
      );
      return repo.events(page, id);
    },
    async overview(guild: Guild, actor: VerificationActor) {
      await authorize(guild, actor, "verification.view");
      return { totals: await repo.stats(), enabled: await repo.enabled() };
    },
    async roleStatus(guild: Guild, actor: VerificationActor, id: string) {
      await authorize(guild, actor, "verification.search");
      const role = (await getEntrance(guildId)).verified;
      const target = await member(guild, id);
      return !!(role && target?.roles.cache.has(role));
    },
    async prepare(
      guild: Guild,
      actor: VerificationActor,
      user: string,
      action: StaffChange,
      reason: string,
      nickname?: string,
    ) {
      await authorize(guild, actor, caps[action]);
      requireCondition(
        actor.userId !== user &&
          user !== guild.ownerId &&
          reason.length >= 5 &&
          reason.length <= 400 &&
          safeUserText(reason),
        "invalid",
      );
      if (action === "nickname")
        requireCondition(nickname && normalizeNickname(nickname), "invalid");
      const row = await repo.get(user);
      requireCondition(row && row.status !== "reset", "missing");
      const target = await member(guild, user);
      const staff = await authorize(guild, actor, caps[action]);
      requireCondition(
        !target ||
          actor.userId === guild.ownerId ||
          staff.roles.highest.comparePositionTo(target.roles.highest) > 0,
      );
      const token = randomBytes(14).toString("base64url");
      for (const [key, value] of confirmations)
        if (
          value.expires <= Date.now() ||
          (value.user === user && value.actor === actor.userId)
        )
          confirmations.delete(key);
      requireCondition(confirmations.size < 500, "conflict");
      confirmations.set(token, {
        actor: actor.userId,
        user,
        action,
        reason,
        updated: row.updatedAt,
        expires: Date.now() + 120_000,
        ...(nickname ? { nickname } : {}),
      });
      return { token, row };
    },
    async confirm(guild: Guild, actor: VerificationActor, token: string) {
      const draft = confirmations.get(token);
      requireCondition(
        draft && draft.actor === actor.userId && draft.expires > Date.now(),
        "confirmationInvalid",
      );
      const staff = await authorize(guild, actor, caps[draft.action]);
      requireCondition(confirmations.delete(token), "confirmationInvalid");
      return exclusive(draft.user, async () => {
        const target = await member(guild, draft.user);
        requireCondition(
          !target ||
            staff.id === guild.ownerId ||
            staff.roles.highest.comparePositionTo(target.roles.highest) > 0,
        );
        const result = await repo.staffChange(
          draft.user,
          actor.userId,
          draft.action,
          draft.reason,
          draft.updated,
          draft.nickname,
        );
        if (result !== "saved") return result;
        const row = await repo.get(draft.user);
        if (row) await synchronize(guild, row, target ?? undefined);
        if (draft.action === "nickname" && draft.nickname && target)
          await notify(target, "correction", draft.nickname);
        return "saved";
      });
    },
    async changeSetting(
      guild: Guild,
      actor: VerificationActor,
      enabled: boolean,
      reason: string,
    ) {
      await authorize(guild, actor, "verification.settings");
      requireCondition(
        reason.length >= 5 && reason.length <= 400 && safeUserText(reason),
        "invalid",
      );
      await repo.setEnabled(enabled, actor.userId, reason);
    },
    async setLog(guild: Guild, actor: VerificationActor, channelId: string) {
      const staff = await authorize(guild, actor, "verification.logs");
      const destination = await destinationChannel(guild, staff, channelId);
      requireCondition(
        privateModerationDestination(
          destination,
          (await store.policies(guildId)).staff,
          "verification.logs",
        ),
        "invalid",
      );
      await store.initialize(guildId);
      await store.db
        .insert(logDestinations)
        .values({ guildId, category: "registration-logs", channelId })
        .onConflictDoUpdate({
          target: [logDestinations.guildId, logDestinations.category],
          set: { channelId },
        });
      await store.audit({
        guildId,
        actorId: actor.userId,
        action: "registration.log-destination",
        category: "registration-logs",
        outcome: "recorded",
        state: { channelId },
      });
    },
    async delegate(
      guild: Guild,
      actor: VerificationActor,
      roleId: string,
      capability: Capability,
      allowed: boolean,
    ) {
      const staff = await authorize(guild, actor, "configure");
      const role = await guild.roles.fetch(roleId, { force: true });
      requireCondition(
        capability.startsWith("verification.") &&
          role &&
          !role.managed &&
          role.id !== guildId &&
          !staff.roles.cache.has(role.id) &&
          (staff.id === guild.ownerId ||
            staff.roles.highest.comparePositionTo(role) > 0),
        "denied",
      );
      await store.initialize(guildId);
      await store.db.transaction(async (tx) => {
        await tx
          .insert(staffPolicies)
          .values({ guildId, roleId, capability, allowed })
          .onConflictDoUpdate({
            target: [
              staffPolicies.guildId,
              staffPolicies.roleId,
              staffPolicies.capability,
            ],
            set: { allowed },
          });
        await tx.insert(auditEvents).values({
          guildId,
          actorId: staff.id,
          category: "registration-logs",
          action: "registration.permissions",
          outcome: "recorded",
          state: { roleId, capability, allowed },
        });
      });
    },
  };
}
export type RegistrationService = ReturnType<typeof createRegistration>;
