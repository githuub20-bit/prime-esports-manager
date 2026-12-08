import express, { type ErrorRequestHandler } from "express";
import { randomUUID } from "node:crypto";
import {
  PermissionFlagsBits as P,
  ChannelType,
  PermissionsBitField,
  type Guild,
  type GuildMember,
} from "discord.js";
import {
  and,
  count,
  desc,
  eq,
  gte,
  lte,
  isNotNull,
  sql,
  type SQL,
} from "drizzle-orm";
import { z } from "zod";
import type { Logger } from "pino";
import {
  auditEvents,
  assignments,
  guildSettings,
  operations,
  rolePolicies,
} from "../db/management.js";
import { languagePreferences } from "../db/schema.js";
import { announcementMessages as announcementRecords } from "../db/announcements.js";
import {
  platformStaff,
  platformStaffRoles,
  webMemberPolicies,
} from "../db/web-auth.js";
import type { createStorage } from "../storage.js";
import type { ServiceStatus } from "../health.js";
import type { RegistrationService } from "../verification/registration.js";
import type { createEntrance } from "../verification/entrance.js";
import type { AutoModeration } from "../automod/service.js";
import type { createAnnouncements } from "../announcements/service.js";
import type { createLogging } from "../logging/service.js";
import { logCategories, autoLogCategories } from "../logging/events.js";
import {
  member,
  Rejection,
  requireCondition,
  safeUserText,
  snowflakePattern,
  selectedRole,
  privateModerationDestination,
} from "./discord.js";
import { webAuth, webConfig } from "./web-auth.js";
import {
  administerServer,
  createPlatformDirectory,
  platformIdentity,
  staffCapability,
  type Identity,
} from "./platform-access.js";
import process from "node:process";
import type { createPlatformSync } from "./platform-sync.js";
import { capabilities, safeRole, type Capability } from "./policy.js";
import type { ManagementService } from "./service.js";
import { mutationCaps, type PanelMutation } from "../panel/actions.js";
import { draftSchema } from "../announcements/draft.js";
import {
  policySchema,
  sections,
  categories as automodCategories,
} from "../automod/policy.js";
import { textChannel } from "./discord.js";
import { auditCorrelation } from "./audit-context.js";
import { channelMutation, createWebChannels } from "./web-channels.js";
import { createWebAuthStore } from "./web-auth-store.js";

type Access = {
  guild: Guild;
  actor: GuildMember;
  grants: Capability[];
  identity: Identity;
  title: string;
};
const querySchema = z.strictObject({
  page: z
    .string()
    .regex(/^\d{1,4}$/)
    .default("0")
    .transform(Number),
  q: z.string().trim().min(1).max(80).optional(),
  target: z.string().regex(snowflakePattern).optional(),
});
const size = 20;
const staffLabel = z
  .string()
  .trim()
  .min(1)
  .max(60)
  .refine(safeUserText)
  .refine(
    (value) =>
      !["platform developer", "esports administrator"].includes(
        value.normalize("NFKC").toLowerCase(),
      ),
  );
const roleStudioPermissions = [
  "ViewChannel",
  "SendMessages",
  "ReadMessageHistory",
  "AddReactions",
  "AttachFiles",
  "Connect",
  "Speak",
  "UseApplicationCommands",
] as const;
const auditQuery = querySchema.extend({
  actor: z.string().regex(snowflakePattern).optional(),
  category: z
    .string()
    .regex(/^[a-z][a-z-]{1,60}$/)
    .optional(),
  from: z.iso.datetime().optional(),
  to: z.iso.datetime().optional(),
  format: z.enum(["csv", "csv-range"]).optional(),
});

export function createWebManagement(options: {
  config: NonNullable<ReturnType<typeof webConfig>>;
  applicationId: string;
  guild: () => Guild | undefined;
  storage: ReturnType<typeof createStorage>;
  registration?: RegistrationService | undefined;
  entrance?: ReturnType<typeof createEntrance>;
  logging?: ReturnType<typeof createLogging>;
  playerDmActions?: readonly string[];
  automatic: AutoModeration;
  management: ManagementService;
  announcements: ReturnType<typeof createAnnouncements>;
  status: () => ServiceStatus;
  logger: Logger;
  request?: typeof fetch;
  synchronization?: ReturnType<typeof createPlatformSync>;
}) {
  const { storage, registration, automatic, announcements, logger } = options;
  const { db } = storage.management;
  const directory = createPlatformDirectory(db);
  const securityEvents: { event: string; date: string }[] = [];
  const channelsService = createWebChannels(storage.management);
  const router = express.Router();
  function memberPolicies(guildId: string, userId: string) {
    return db
      .select({
        capability: webMemberPolicies.capability,
        allowed: webMemberPolicies.allowed,
      })
      .from(webMemberPolicies)
      .where(
        and(
          eq(webMemberPolicies.guildId, guildId),
          eq(webMemberPolicies.userId, userId),
        ),
      );
  }
  router.use((_req, res, next) => {
    res.locals.requestId = randomUUID();
    res.set("X-Request-Id", res.locals.requestId);
    next();
  });
  router.use(
    webAuth(
      options.config,
      options.applicationId,
      options.guild,
      storage.management,
      options.request,
      createWebAuthStore(db),
      directory,
      (event) => {
        if (securityEvents.length === 100) securityEvents.shift();
        securityEvents.push({ event, date: new Date().toISOString() });
      },
    ),
  );
  router.use((req, res, next) => {
    if (
      /^\/(?:registrations?|registration-history|registration-settings|verification-setup)(?:\/|$)/.test(
        req.path,
      )
    ) {
      res.status(404).json({ error: "missing" });
      return;
    }
    const access: Access = res.locals.access;
    if (
      req.method === "POST" &&
      access.identity === "developer" &&
      options.config.developerManagement === "read-only" &&
      !["/language", "/developer-sync"].includes(req.path)
    ) {
      res.status(403).json({ error: "denied" });
      return;
    }
    if (req.method === "POST")
      auditCorrelation.run("web:" + res.locals.requestId, next);
    else next();
  });
  router.use((req, res, next) => {
    const studio =
      req.path === "/announcements" || req.path === "/announcement-template";
    return express.json({ limit: studio ? "384kb" : "16kb" })(req, res, next);
  });

  function requireAccess(access: Access, cap: Capability) {
    requireCondition(access.grants.includes(cap));
  }
  function requireOwner(access: Access) {
    requireCondition(administerServer(options.config, access.actor.id));
  }
  function requireOperation(access: Access, action: PanelMutation) {
    requireAccess(access, mutationCaps[action]);
    if (["add", "remove", "slowmode", "lock", "unlock"].includes(action))
      requireOwner(access);
  }
  function pageRows<T>(rows: T[], limit: number) {
    return { items: rows.slice(0, limit), more: rows.length > limit };
  }
  const profile = (person: GuildMember) => ({
    id: person.id,
    username: person.user.username,
    displayName: person.displayName,
    avatar: person.displayAvatarURL(),
    nickname: person.nickname ?? null,
    joinedAt: person.joinedAt?.toISOString() ?? null,
  });
  router.get("/session", async (_req, res) => {
    const { guild, actor, grants, identity, title }: Access = res.locals.access;
    res.json({
      user: profile(actor),
      portalOwner: administerServer(options.config, actor.id),
      identity,
      title,
      guild: guild.name,
      grants: registration
        ? grants
        : grants.filter((cap) => !cap.startsWith("verification.")),
      manageChannels:
        grants.includes("channels.read") ||
        (grants.includes("channels.manage") &&
          actor.permissions.has(P.ManageChannels)),
      writeChannels:
        grants.includes("channels.manage") &&
        actor.permissions.has(P.ManageChannels),
      guildId: guild.id,
      language: (await storage.getLanguage(guild.id, actor.id)) ?? "en",
      csrf: res.locals.csrf,
    });
  });
  router.get("/developer", (_req, res) => {
    const access: Access = res.locals.access;
    requireCondition(access.identity === "developer");
    const status = options.status();
    res.json({
      ...status,
      api: true,
      uptimeSeconds: Math.floor(process.uptime()),
      readiness: status.gateway && status.database,
      security: securityEvents
        .filter((entry) => Date.now() - Date.parse(entry.date) < 86_400_000)
        .reverse(),
      ...(options.synchronization
        ? { sync: options.synchronization.status() }
        : {}),
    });
  });
  router.post("/developer-sync", async (req, res) => {
    const access: Access = res.locals.access;
    requireCondition(
      access.identity === "developer" && options.synchronization,
    );
    z.strictObject({ confirmed: z.literal(true) }).parse(req.body);
    await options.synchronization.reconcile();
    res.json(options.synchronization.status());
  });
  router.get("/staff-account", async (req, res) => {
    const access: Access = res.locals.access;
    requireOwner(access);
    const { id } = z
      .strictObject({ id: z.string().regex(snowflakePattern) })
      .parse(req.query);
    requireCondition(platformIdentity(options.config, id) === "staff");
    const [account] = await db
      .select()
      .from(platformStaff)
      .where(
        and(
          eq(platformStaff.guildId, access.guild.id),
          eq(platformStaff.userId, id),
        ),
      );
    res.json({ account: account ?? null });
  });
  router.post("/staff-account", async (req, res) => {
    const access: Access = res.locals.access;
    requireOwner(access);
    const { guild, actor } = access;
    const input = z
      .strictObject({
        id: z.string().regex(snowflakePattern),
        status: z.enum(["invited", "active", "suspended", "revoked"]),
        title: staffLabel,
        roleId: z.uuid().nullable().default(null),
        web: z.boolean(),
        bot: z.boolean(),
        note: z.string().trim().max(500).refine(safeUserText),
        expiresAt: z.iso.datetime().nullable(),
        confirmed: z.literal(true),
      })
      .parse(req.body);
    const { id, status, title, roleId, web, bot, note } = input;
    requireCondition(platformIdentity(options.config, id) === "staff");
    const target = await member(guild, id);
    requireCondition(target && !target.user.bot, "missing");
    await storage.management.initialize(guild.id);
    const values = {
      status,
      title,
      roleId,
      web,
      bot,
      note,
      expiresAt: input.expiresAt ? new Date(input.expiresAt) : null,
    };
    await db.transaction(async (tx) => {
      await tx.execute(
        sql`select pg_advisory_xact_lock(hashtext(${guild.id}), 62)`,
      );
      if (values.roleId)
        requireCondition(
          (
            await tx
              .select({ id: platformStaffRoles.id })
              .from(platformStaffRoles)
              .where(
                and(
                  eq(platformStaffRoles.guildId, guild.id),
                  eq(platformStaffRoles.id, values.roleId),
                ),
              )
              .limit(1)
          ).length,
          "missing",
        );
      const scope = and(
        eq(platformStaff.guildId, guild.id),
        eq(platformStaff.userId, id),
      );
      const [existing] = await tx
        .select({ userId: platformStaff.userId })
        .from(platformStaff)
        .where(scope)
        .limit(1);
      if (!existing)
        await tx
          .delete(webMemberPolicies)
          .where(
            and(
              eq(webMemberPolicies.guildId, guild.id),
              eq(webMemberPolicies.userId, id),
            ),
          );
      await tx
        .insert(platformStaff)
        .values({
          guildId: guild.id,
          userId: id,
          invitedBy: actor.id,
          ...values,
        })
        .onConflictDoUpdate({
          target: [platformStaff.guildId, platformStaff.userId],
          set: values,
        });
      await tx.insert(auditEvents).values({
        guildId: guild.id,
        actorId: actor.id,
        targetId: id,
        action: "configuration.staff-access",
        category: "command-logs",
        outcome: "successful",
        state: { status: input.status, web: input.web, bot: input.bot },
        correlationId: auditCorrelation.getStore(),
      });
    });
    res.sendStatus(204);
  });
  router.get("/staff-roles", async (_req, res) => {
    const access: Access = res.locals.access;
    requireOwner(access);
    const items = await db
      .select({
        id: platformStaffRoles.id,
        name: platformStaffRoles.name,
        description: platformStaffRoles.description,
        color: platformStaffRoles.color,
        grants: platformStaffRoles.grants,
        members:
          sql<number>`(select count(*) from ${platformStaff} where ${platformStaff.guildId} = ${platformStaffRoles.guildId} and ${platformStaff.roleId} = ${platformStaffRoles.id})`.mapWith(
            Number,
          ),
      })
      .from(platformStaffRoles)
      .where(eq(platformStaffRoles.guildId, access.guild.id))
      .orderBy(platformStaffRoles.name)
      .limit(101);
    res.json({ items, capabilities: capabilities.filter(staffCapability) });
  });
  router.post("/staff-roles", async (req, res) => {
    const access: Access = res.locals.access;
    requireOwner(access);
    const { guild, actor } = access;
    const input = z
      .discriminatedUnion("action", [
        z.strictObject({
          action: z.literal("save"),
          id: z.uuid().optional(),
          confirmed: z.literal(true),
          name: staffLabel,
          description: z.string().trim().max(250).refine(safeUserText),
          color: z.string().regex(/^#[0-9a-f]{6}$/i),
          grants: z.array(z.enum(capabilities)).max(capabilities.length),
        }),
        z.strictObject({
          action: z.literal("delete"),
          id: z.uuid(),
          confirmed: z.literal(true),
        }),
      ])
      .parse(req.body);
    await storage.management.initialize(guild.id);
    await db.transaction(async (tx) => {
      await tx.execute(
        sql`select pg_advisory_xact_lock(hashtext(${guild.id}), 62)`,
      );
      const scope = and(
        eq(platformStaffRoles.guildId, guild.id),
        input.id ? eq(platformStaffRoles.id, input.id) : undefined,
      );
      if (input.action === "delete") {
        const rows = await tx
          .select({ total: count() })
          .from(platformStaff)
          .where(
            and(
              eq(platformStaff.guildId, guild.id),
              eq(platformStaff.roleId, input.id),
            ),
          );
        requireCondition(rows[0]?.total === 0, "conflict");
        requireCondition(
          (
            await tx
              .delete(platformStaffRoles)
              .where(scope)
              .returning({ id: platformStaffRoles.id })
          ).length,
          "missing",
        );
      } else {
        requireCondition(input.grants.every(staffCapability));
        const values = {
          name: input.name,
          description: input.description,
          color: input.color,
          grants: [...new Set(input.grants)],
        };
        if (input.id)
          requireCondition(
            (
              await tx
                .update(platformStaffRoles)
                .set(values)
                .where(scope)
                .returning({ id: platformStaffRoles.id })
            ).length,
            "missing",
          );
        else {
          const [row] = await tx
            .select({ total: count() })
            .from(platformStaffRoles)
            .where(scope);
          requireCondition(row && row.total < 100, "conflict");
          await tx
            .insert(platformStaffRoles)
            .values({ guildId: guild.id, ...values });
        }
      }
      await tx.insert(auditEvents).values({
        guildId: guild.id,
        actorId: actor.id,
        action: "configuration.staff-role",
        category: "command-logs",
        outcome: "successful",
        state: { action: input.action, id: input.id ?? null },
        correlationId: auditCorrelation.getStore(),
      });
    });
    res.sendStatus(204);
  });
  router.post("/language", async (req, res) => {
    const { guild, actor }: Access = res.locals.access;
    const { language } = z
      .strictObject({ language: z.enum(["en", "ru", "az"]) })
      .parse(req.body);
    await db.transaction(async (tx) => {
      await tx
        .insert(guildSettings)
        .values({ guildId: guild.id })
        .onConflictDoNothing();
      await tx
        .insert(languagePreferences)
        .values({ guildId: guild.id, userId: actor.id, language })
        .onConflictDoUpdate({
          target: [languagePreferences.guildId, languagePreferences.userId],
          set: { language },
        });
      await tx.insert(auditEvents).values({
        guildId: guild.id,
        actorId: actor.id,
        targetId: actor.id,
        action: "language",
        category: "command-logs",
        outcome: "successful",
        delivery: "disabled",
        correlationId: "web:" + res.locals.requestId,
      });
    });
    res.sendStatus(204);
  });
  router.get("/overview", async (_req, res) => {
    const { guild, actor, grants }: Access = res.locals.access;
    const since = new Date(Date.now() - 14 * 86_400_000);
    const [
      cases,
      temporary,
      staffCount,
      activity,
      automaticSummary,
      recentAnnouncements,
    ] = await Promise.all([
      grants.includes("moderation.read")
        ? db
            .select({
              total: count(),
              recentWarnings: sql<number>`count(*) filter (where
                  ${operations.kind} = 'warn' and
                  ${operations.status} = 'successful' and
                  ${operations.createdAt} >= ${since.toISOString()}::timestamptz
                )`.mapWith(Number),
            })
            .from(operations)
            .where(
              and(
                eq(operations.guildId, guild.id),
                isNotNull(operations.caseNumber),
              ),
            )
        : [],
      grants.includes("temporary.read")
        ? db
            .select({ total: count() })
            .from(assignments)
            .where(
              and(
                eq(assignments.guildId, guild.id),
                eq(assignments.status, "active"),
              ),
            )
        : [],
      administerServer(options.config, actor.id)
        ? db
            .select({ total: count() })
            .from(platformStaff)
            .where(
              and(
                eq(platformStaff.guildId, guild.id),
                sql`${platformStaff.status} in ('active', 'invited')`,
              ),
            )
        : [],
      grants.includes("audit.read")
        ? db
            .select({
              id: auditEvents.id,
              actorId: auditEvents.actorId,
              action: auditEvents.action,
              status: auditEvents.outcome,
              date: auditEvents.createdAt,
            })
            .from(auditEvents)
            .where(eq(auditEvents.guildId, guild.id))
            .orderBy(desc(auditEvents.createdAt), desc(auditEvents.id))
            .limit(8)
        : null,
      grants.includes("automod.view")
        ? automatic.stats(guild, { guildId: guild.id, userId: actor.id })
        : null,
      grants.includes("announcement.history")
        ? db
            .select({ total: count() })
            .from(announcementRecords)
            .where(
              and(
                eq(announcementRecords.guildId, guild.id),
                gte(announcementRecords.publishedAt, since),
              ),
            )
        : [],
    ]);
    res.json({
      members: guild.memberCount,
      cases: cases[0]?.total ?? null,
      temporary: temporary[0]?.total ?? null,
      staffCount: staffCount[0]?.total ?? null,
      activity,
      incidents: automaticSummary?.month ?? null,
      recentWarnings: cases[0]?.recentWarnings ?? null,
      recentAnnouncements: recentAnnouncements[0]?.total ?? null,
    });
  });
  router.get("/overview/trends", async (_req, res) => {
    const { guild, grants }: Access = res.locals.access;
    const since = new Date();
    since.setUTCHours(0, 0, 0, 0);
    since.setUTCDate(since.getUTCDate() - 13);
    const caseDay = sql<string>`to_char(${operations.createdAt} at time zone 'UTC', 'YYYY-MM-DD')`;
    const cases = await (grants.includes("moderation.read")
      ? db
          .select({ day: caseDay, total: count() })
          .from(operations)
          .where(
            and(
              eq(operations.guildId, guild.id),
              isNotNull(operations.caseNumber),
              eq(operations.status, "successful"),
              gte(operations.createdAt, since),
            ),
          )
          .groupBy(caseDay)
      : null);
    const series = (rows: { day: string; total: number }[] | null) => {
      if (rows === null) return null;
      const byDay = new Map(rows.map((row) => [row.day, row.total]));
      return Array.from({ length: 14 }, (_, offset) => {
        const day = new Date(since.getTime() + offset * 86_400_000)
          .toISOString()
          .slice(0, 10);
        return { day, total: byDay.get(day) ?? 0 };
      });
    };
    res.json({ cases: series(cases) });
  });
  const operationInput = z.strictObject({
    id: z.uuid(),
    action: z.enum(
      Object.keys(mutationCaps) as [PanelMutation, ...PanelMutation[]],
    ),
    target: z.string().regex(snowflakePattern).optional(),
    roleId: z.string().regex(snowflakePattern).optional(),
    assignmentId: z.uuid().optional(),
    reason: z.string().trim().min(5).max(400),
    duration: z.string().max(16).optional(),
    amount: z.string().max(3).optional(),
  });
  const operationResult = (
    row: Awaited<ReturnType<ManagementService["webOperation"]>>,
  ) => ({
    id: row.id,
    status: row.status,
    targetId: row.targetId,
    action: row.kind,
    number: row.caseNumber?.toString(),
  });
  router.post("/operations", async (req, res) => {
    const access: Access = res.locals.access;
    const { guild, actor } = access;
    const {
      id,
      action,
      reason,
      target,
      roleId,
      assignmentId,
      duration,
      amount,
    } = operationInput.parse(req.body);
    requireOperation(access, action);
    const language = (await storage.getLanguage(guild.id, actor.id)) ?? "en";
    const result = await options.management.webOperation(
      guild,
      actor.id,
      language,
      id,
      action,
      {
        reason,
        ...(target ? { target } : {}),
        ...(roleId ? { roleId } : {}),
        ...(assignmentId ? { assignmentId } : {}),
        ...(duration ? { duration } : {}),
        ...(amount ? { amount } : {}),
      },
    );
    res.json(operationResult(result));
  });
  router.post("/operations/confirm", async (req, res) => {
    const access: Access = res.locals.access;
    const { guild, actor } = access;
    const { id } = z.strictObject({ id: z.uuid() }).parse(req.body);
    const pending = await storage.management.findOperation(guild.id, id);
    requireCondition(
      pending?.actorId === actor.id &&
        Object.hasOwn(mutationCaps, pending.kind),
      "confirmationInvalid",
    );
    requireOperation(access, pending.kind as PanelMutation);
    const language = (await storage.getLanguage(guild.id, actor.id)) ?? "en";
    res.json(
      operationResult(
        await options.management.webConfirm(guild, actor.id, language, id),
      ),
    );
  });
  router.get("/players", async (req, res) => {
    const access: Access = res.locals.access;
    const { guild } = access;
    const { q } = querySchema.parse(req.query);
    requireCondition(
      access.grants.some((cap) =>
        ["roles.read", "verification.search", "moderation.read"].includes(cap),
      ),
    );
    if (!q) {
      res.json({ items: [], more: false });
      return;
    }
    const exact = snowflakePattern.test(q);
    const match = exact ? await member(guild, q) : null;
    const matches = exact
      ? match
        ? [match]
        : []
      : [...(await guild.members.search({ query: q, limit: size })).values()];
    if (registration && access.grants.includes("verification.search")) {
      const rows = await registration.inspect(
        guild,
        { guildId: guild.id, userId: access.actor.id },
        q,
        0,
      );
      const users = new Map(matches.map((match) => [match.id, match]));
      for (const row of rows.slice(0, 5)) {
        if (!users.has(row.userId)) {
          const registered = await member(guild, row.userId);
          if (registered) users.set(registered.id, registered);
        }
      }
      res.json(
        pageRows(
          [...users.values()].map((person) => ({
            ...profile(person),
            nickname:
              rows.find((row) => row.userId === person.id)?.nickname ?? null,
          })),
          size,
        ),
      );
      return;
    }
    res.json(pageRows(matches.map(profile), size));
  });
  router.get("/select", async (req, res) => {
    const { guild, actor, grants }: Access = res.locals.access;
    const { kind, q } = z
      .strictObject({
        kind: z.enum(["member", "channel", "role"]),
        q: z.string().trim().max(80).default(""),
      })
      .parse(req.query);
    const matches = (id: string, name: string) =>
      !q || id === q || name.toLowerCase().includes(q.toLowerCase());
    if (kind === "member") {
      requireCondition(
        grants.some((cap) =>
          [
            "moderation.member",
            "roles.write",
            "temporary.write",
            "verification.search",
            "roles.read",
          ].includes(cap),
        ),
      );
      if (!q) {
        res.json([]);
        return;
      }
      const users = snowflakePattern.test(q)
        ? [await member(guild, q)]
        : [...(await guild.members.search({ query: q, limit: 10 })).values()];
      res.json(
        users.flatMap((user) =>
          user
            ? [
                {
                  id: user.id,
                  name: user.displayName,
                  avatar: user.displayAvatarURL(),
                },
              ]
            : [],
        ),
      );
    } else if (kind === "role") {
      requireCondition(
        grants.some((cap) =>
          [
            "roles.write",
            "temporary.write",
            "roles.read",
            "configure",
          ].includes(cap),
        ),
      );
      const roles = (await guild.roles.fetch()).filter(
        (role) => role.id !== guild.id && matches(role.id, role.name),
      );
      res.json(roles.map(({ id, name }) => ({ id, name })).slice(0, 20));
    } else {
      requireCondition(
        grants.some((cap) =>
          [
            "moderation.channel",
            "channels.read",
            "channels.manage",
            "configure",
            "automod.simulate",
          ].includes(cap),
        ),
      );
      const channels = await guild.channels.fetch();
      res.json(
        [...channels.values()]
          .flatMap((channel) =>
            channel &&
            channel.permissionsFor(actor).has(P.ViewChannel) &&
            matches(channel.id, channel.name)
              ? [{ id: channel.id, name: channel.name }]
              : [],
          )
          .slice(0, 20),
      );
    }
  });
  router.get("/player/:id", async (req, res) => {
    const { guild, actor, grants }: Access = res.locals.access;
    requireCondition(
      grants.some((cap) =>
        ["roles.read", "verification.search", "moderation.read"].includes(cap),
      ),
    );
    const id = z.string().regex(snowflakePattern).parse(req.params.id);
    const { page } = querySchema.pick({ page: true }).parse(req.query);
    const historySize = 5;
    const target = await member(guild, id);
    requireCondition(target, "missing");
    const staff = { guildId: guild.id, userId: actor.id };
    const [registrationRows, registrationHistory, cases, temporary, activity] =
      await Promise.all([
        registration && grants.includes("verification.search")
          ? registration.inspect(guild, staff, id, 0)
          : [],
        registration && grants.includes("verification.history")
          ? registration.history(guild, staff, page, id)
          : null,
        grants.includes("moderation.read")
          ? db
              .select({
                id: operations.id,
                action: operations.kind,
                number: operations.caseNumber,
                status: operations.status,
                date: operations.createdAt,
              })
              .from(operations)
              .where(
                and(
                  eq(operations.guildId, guild.id),
                  eq(operations.targetId, id),
                  isNotNull(operations.caseNumber),
                ),
              )
              .orderBy(desc(operations.createdAt), desc(operations.id))
              .limit(historySize + 1)
              .offset(page * historySize)
          : null,
        grants.includes("temporary.read")
          ? db
              .select({
                id: assignments.id,
                roleId: assignments.roleId,
                status: assignments.status,
                date: assignments.expiresAt,
              })
              .from(assignments)
              .where(
                and(
                  eq(assignments.guildId, guild.id),
                  eq(assignments.userId, id),
                ),
              )
              .orderBy(desc(assignments.createdAt), desc(assignments.id))
              .limit(historySize + 1)
              .offset(page * historySize)
          : null,
        grants.includes("audit.read")
          ? db
              .select({
                id: auditEvents.id,
                actorId: auditEvents.actorId,
                action: auditEvents.action,
                status: auditEvents.outcome,
                date: auditEvents.createdAt,
              })
              .from(auditEvents)
              .where(
                and(
                  eq(auditEvents.guildId, guild.id),
                  eq(auditEvents.targetId, id),
                ),
              )
              .orderBy(desc(auditEvents.createdAt), desc(auditEvents.id))
              .limit(historySize + 1)
              .offset(page * historySize)
          : null,
      ]);
    const row = registrationRows.find((entry) => entry.userId === id);
    res.json({
      ...profile(target),
      roles: grants.includes("roles.read")
        ? target.roles.cache
            .filter((role) => role.id !== guild.id)
            .map(({ id, name, hexColor }) => ({ id, name, color: hexColor }))
        : null,
      timeoutUntil: grants.includes("moderation.read")
        ? target.communicationDisabledUntil
        : null,
      registration: row
        ? { name: row.nickname, status: row.status, source: row.source }
        : null,
      historyMore: [cases, temporary, activity, registrationHistory].some(
        (entries) => (entries?.length ?? 0) > historySize,
      ),
      cases:
        cases?.slice(0, historySize).map((entry) => ({
          ...entry,
          number: entry.number?.toString(),
        })) ?? null,
      temporary: temporary?.slice(0, historySize) ?? null,
      audit: activity?.slice(0, historySize) ?? null,
      registrations:
        registrationHistory?.slice(0, historySize).map((entry) => ({
          id: entry.id,
          action: entry.action,
          date: entry.createdAt,
          name: entry.nickname,
          before: entry.before,
        })) ?? null,
    });
  });
  router.get("/cases", async (req, res) => {
    const access: Access = res.locals.access;
    requireAccess(access, "moderation.read");
    const { page, target, q } = querySchema.parse(req.query);
    const filters: SQL[] = [
      eq(operations.guildId, access.guild.id),
      isNotNull(operations.caseNumber),
    ];
    if (target) filters.push(eq(operations.targetId, target));
    if (q) {
      requireCondition(
        /^[1-9]\d{0,18}$/.test(q) && BigInt(q) <= 9223372036854775807n,
        "invalid",
      );
      filters.push(eq(operations.caseNumber, BigInt(q)));
    }
    const rows = await db
      .select({
        id: operations.id,
        actorId: operations.actorId,
        targetId: operations.targetId,
        action: operations.kind,
        status: operations.status,
        number: operations.caseNumber,
        date: operations.createdAt,
      })
      .from(operations)
      .where(and(...filters))
      .orderBy(desc(operations.createdAt), desc(operations.id))
      .limit(size + 1)
      .offset(page * size);
    res.json(
      pageRows(
        rows.map((row) => ({ ...row, number: row.number?.toString() })),
        size,
      ),
    );
  });
  router.get("/case", async (req, res) => {
    const access: Access = res.locals.access;
    requireAccess(access, "moderation.read");
    const { id } = z.strictObject({ id: z.uuid() }).parse(req.query);
    const row = await storage.management.findOperation(access.guild.id, id);
    requireCondition(row?.caseNumber, "missing");
    res.json({
      id: row.id,
      number: row.caseNumber.toString(),
      actorId: row.actorId,
      targetId: row.targetId,
      action: row.kind,
      status: row.status,
      reason: row.reason,
      date: row.createdAt,
      expires: row.expiresAt,
      duration: row.data.duration ?? null,
    });
  });
  router.get("/temporary", async (req, res) => {
    const access: Access = res.locals.access;
    requireAccess(access, "temporary.read");
    const { page, target } = querySchema.parse(req.query);
    const rows = await db
      .select({
        id: assignments.id,
        targetId: assignments.userId,
        roleId: assignments.roleId,
        actorId: assignments.actorId,
        status: assignments.status,
        date: assignments.expiresAt,
      })
      .from(assignments)
      .where(
        and(
          eq(assignments.guildId, access.guild.id),
          target ? eq(assignments.userId, target) : undefined,
        ),
      )
      .orderBy(desc(assignments.expiresAt), desc(assignments.id))
      .limit(size + 1)
      .offset(page * size);
    res.json(pageRows(rows, size));
  });
  router.get("/roles", async (req, res) => {
    const access: Access = res.locals.access;
    requireAccess(access, "roles.read");
    const { page, q } = querySchema.parse(req.query);
    const roles = [...(await access.guild.roles.fetch()).values()]
      .filter(
        (role) =>
          !q ||
          role.name.toLowerCase().includes(q.toLowerCase()) ||
          role.id === q,
      )
      .sort((a, b) => b.comparePositionTo(a));
    res.json(
      pageRows(
        roles.slice(page * size, page * size + size + 1).map((role) => ({
          id: role.id,
          name: role.name,
          color: role.hexColor,
          position: role.position,
          managed: role.managed || role.id === access.guild.id,
          permissions: role.permissions.toArray(),
          hoist: role.hoist,
          mentionable: role.mentionable,
        })),
        size,
      ),
    );
  });
  router.post("/role", async (req, res) => {
    const access: Access = res.locals.access;
    requireOwner(access);
    const { guild, actor } = access;
    const details = {
      name: z.string().trim().min(1).max(100),
      color: z.string().regex(/^#[a-f0-9]{6}$/i),
      hoist: z.boolean(),
      mentionable: z.boolean(),
      permissions: z
        .array(z.enum(roleStudioPermissions))
        .max(roleStudioPermissions.length)
        .optional(),
    };
    const base = {
      id: z.uuid(),
      confirmed: z.literal(true),
      reason: z.string().trim().min(5).max(400),
    };
    const target = z.string().regex(snowflakePattern);
    const input = z
      .discriminatedUnion("action", [
        z.strictObject({ ...base, ...details, action: z.literal("create") }),
        z.strictObject({
          ...base,
          ...details,
          action: z.literal("edit"),
          target,
        }),
        z.strictObject({ ...base, action: z.literal("clone"), target }),
        z.strictObject({ ...base, action: z.literal("delete"), target }),
        z.strictObject({
          ...base,
          action: z.literal("position"),
          target,
          position: z.number().int().min(1).max(249),
        }),
      ])
      .parse(req.body);
    const bot = await member(guild, guild.client.user.id);
    requireCondition(
      bot &&
        actor.permissions.has(P.ManageRoles) &&
        bot.permissions.has(P.ManageRoles),
    );
    const role =
      input.action === "create"
        ? null
        : await selectedRole(guild, input.target);
    if (role) {
      const policies = await storage.management.policies(guild.id);
      requireCondition(
        safeRole(
          role,
          true,
          policies.roles.some(
            (policy) => policy.roleId === role.id && policy.protected,
          ),
        ) &&
          !policies.staff.some((policy) => policy.roleId === role.id) &&
          bot.roles.highest.comparePositionTo(role) > 0 &&
          (actor.id === guild.ownerId ||
            actor.roles.highest.comparePositionTo(role) > 0),
      );
    }
    if (input.action === "position")
      requireCondition(
        actor.id === guild.ownerId &&
          input.position < bot.roles.highest.position,
      );
    if (input.action === "clone") {
      requireCondition(
        role &&
          actor.permissions.has(role.permissions) &&
          bot.permissions.has(role.permissions),
      );
    }
    let permissions: PermissionsBitField | undefined;
    if (
      (input.action === "create" || input.action === "edit") &&
      input.permissions
    ) {
      requireCondition(
        actor.permissions.has(input.permissions) &&
          bot.permissions.has(input.permissions),
      );
      permissions = new PermissionsBitField(role?.permissions.bitfield ?? 0n)
        .remove(roleStudioPermissions)
        .add(input.permissions);
    }
    const operation = await storage.management.createOperation({
      guildId: guild.id,
      actorId: actor.id,
      targetId: role?.id ?? guild.id,
      interactionId: "web:" + actor.id + ":" + input.id,
      kind: "role." + input.action,
      reason: input.reason,
      status: "running",
      subject: role ? "role:" + role.id : null,
    });
    requireCondition(operation, "conflict");
    const event = {
      guildId: guild.id,
      actorId: actor.id,
      targetId: role?.id ?? guild.id,
      action: "role." + input.action,
      category: "role-logs" as const,
      reason: input.reason,
      referenceId: operation.id,
      correlationId: auditCorrelation.getStore(),
    };
    await storage.management.audit({
      ...event,
      outcome: "pending",
      delivery: "disabled",
    });
    try {
      if (input.action === "create" || input.action === "edit") {
        const colors = {
          primaryColor: Number.parseInt(input.color.slice(1), 16),
        };
        const values = {
          name: input.name,
          colors,
          hoist: input.hoist,
          mentionable: input.mentionable,
          ...(permissions ? { permissions } : {}),
          reason: input.reason,
        };
        const result = role
          ? await role.edit(values)
          : await guild.roles.create(values);
        event.targetId = result.id;
      } else {
        requireCondition(role, "missing");
        if (input.action === "delete") await role.delete(input.reason);
        else if (input.action === "position")
          await role.setPosition(input.position, { reason: input.reason });
        else {
          const result = await guild.roles.create({
            name: role.name,
            colors: {
              primaryColor: role.colors.primaryColor,
              ...(role.colors.secondaryColor === null
                ? {}
                : { secondaryColor: role.colors.secondaryColor }),
              ...(role.colors.tertiaryColor === null
                ? {}
                : { tertiaryColor: role.colors.tertiaryColor }),
            },
            hoist: role.hoist,
            mentionable: role.mentionable,
            permissions: role.permissions,
            reason: input.reason,
          });
          event.targetId = result.id;
        }
      }
    } catch (error) {
      await storage.management.completeOperation(
        guild.id,
        operation.id,
        { status: "uncertain" },
        { ...event, outcome: "uncertain" },
      );
      throw error;
    }
    await storage.management.completeOperation(
      guild.id,
      operation.id,
      { status: "successful", result: event.targetId },
      { ...event, outcome: "successful" },
    );
    res.json({ id: event.targetId });
  });
  router.get("/role-policies", async (_req, res) => {
    const access: Access = res.locals.access;
    requireOwner(access);
    const { roles } = await storage.management.policies(access.guild.id);
    res.json({
      items: roles.map(({ roleId, assignable, protected: protectedRole }) => ({
        roleId,
        assignable,
        protectedRole,
      })),
    });
  });
  router.post("/role-policies", async (req, res) => {
    const access: Access = res.locals.access;
    requireOwner(access);
    const { guild, actor } = access;
    const input = z
      .strictObject({
        roleId: z.string().regex(snowflakePattern),
        assignable: z.boolean(),
        protectedRole: z.boolean(),
        confirmed: z.literal(true),
      })
      .parse(req.body);
    const role = await selectedRole(guild, input.roleId);
    const { staff } = await storage.management.policies(guild.id);
    requireCondition(
      role.id !== guild.id &&
        !role.managed &&
        (actor.id === guild.ownerId ||
          actor.roles.highest.comparePositionTo(role) > 0) &&
        (!input.assignable ||
          (safeRole(role, true, input.protectedRole) &&
            !staff.some((policy) => policy.roleId === role.id))),
    );
    await storage.management.initialize(guild.id);
    await db.transaction(async (tx) => {
      const values = {
        assignable: input.assignable,
        protected: input.protectedRole,
      };
      await tx
        .insert(rolePolicies)
        .values({ guildId: guild.id, roleId: role.id, ...values })
        .onConflictDoUpdate({
          target: [rolePolicies.guildId, rolePolicies.roleId],
          set: values,
        });
      await tx.insert(auditEvents).values({
        guildId: guild.id,
        actorId: actor.id,
        targetId: role.id,
        action: "configuration.roles",
        category: "role-logs",
        outcome: "successful",
        state: values,
        correlationId: auditCorrelation.getStore(),
      });
    });
    res.sendStatus(204);
  });
  router.get("/channels", async (req, res) => {
    const { guild, actor, grants }: Access = res.locals.access;
    requireCondition(grants.includes("channels.read"));
    const { page, q } = querySchema.parse(req.query);
    const channels = [...(await guild.channels.fetch()).values()].flatMap(
      (channel) =>
        channel &&
        channel.permissionsFor(actor).has(P.ViewChannel) &&
        (!q ||
          channel.name.toLowerCase().includes(q.toLowerCase()) ||
          channel.id === q)
          ? [channel]
          : [],
    );
    channels.sort(
      (a, b) => a.rawPosition - b.rawPosition || a.id.localeCompare(b.id),
    );
    res.json(
      pageRows(
        channels.slice(page * size, page * size + size + 1).map((channel) => ({
          id: channel.id,
          name: channel.name,
          position: channel.rawPosition,
          parent: channel.parentId,
          type: ChannelType[channel.type],
        })),
        size,
      ),
    );
  });
  router.get("/channel", async (req, res) => {
    const access: Access = res.locals.access;
    const { guild, actor } = access;
    const { id, subject, kind } = z
      .strictObject({
        id: z.string().regex(snowflakePattern),
        subject: z.string().regex(snowflakePattern).optional(),
        kind: z.enum(["role", "member"]).default("role"),
      })
      .parse(req.query);
    if (subject) requireOwner(access);
    res.json(
      await channelsService.detail(
        guild,
        actor.id,
        id,
        subject ? { id: subject, kind } : undefined,
      ),
    );
  });
  router.post("/channel", async (req, res) => {
    const access: Access = res.locals.access;
    requireOwner(access);
    const { guild, actor } = access;
    res.json(
      await channelsService.mutate(
        guild,
        actor.id,
        channelMutation.parse(req.body),
      ),
    );
  });
  router.get("/registrations", async (req, res) => {
    const { guild, actor }: Access = res.locals.access;
    const { page, q } = querySchema.parse(req.query);
    requireCondition(registration, "missing");
    const rows = await registration.inspect(
      guild,
      { guildId: guild.id, userId: actor.id },
      q,
      page,
    );
    res.json(
      pageRows(
        rows.map((row) => ({
          id: row.userId,
          name: row.nickname,
          status: row.status,
          source: row.source,
        })),
        5,
      ),
    );
  });
  router.post("/registrations/prepare", async (req, res) => {
    const { guild, actor }: Access = res.locals.access;
    requireCondition(registration, "missing");
    const { target, action, reason, nickname } = z
      .strictObject({
        target: z.string().regex(snowflakePattern),
        action: z.enum(["nickname", "recover", "restrict", "reset"]),
        reason: z.string().trim().min(5).max(400),
        nickname: z.string().min(3).max(15).optional(),
      })
      .parse(req.body);
    requireCondition(
      action === "nickname" || nickname === undefined,
      "invalid",
    );
    const prepared = await registration.prepare(
      guild,
      { guildId: guild.id, userId: actor.id },
      target,
      action,
      reason,
      nickname,
    );
    res.json({
      token: prepared.token,
      id: prepared.row.userId,
      name: prepared.row.nickname,
    });
  });
  router.get("/registration-history", async (req, res) => {
    const { guild, actor }: Access = res.locals.access;
    requireCondition(registration, "missing");
    const { page, target } = querySchema
      .pick({ page: true, target: true })
      .parse(req.query);
    const rows = await registration.history(
      guild,
      { guildId: guild.id, userId: actor.id },
      page,
      target,
    );
    res.json(
      pageRows(
        rows.map(({ id, userId, action, before, nickname, createdAt }) => ({
          id,
          userId,
          action,
          before,
          nickname,
          date: createdAt,
        })),
        5,
      ),
    );
  });
  router.get("/registration-settings", async (_req, res) => {
    const { guild, actor, grants }: Access = res.locals.access;
    requireCondition(registration && grants.includes("verification.settings"));
    const overview = await registration.overview(guild, {
      guildId: guild.id,
      userId: actor.id,
    });
    res.json({ enabled: overview.enabled });
  });
  router.get("/verification-setup", async (_req, res) => {
    const access: Access = res.locals.access;
    requireAccess(access, "configure");
    requireCondition(options.entrance, "missing");
    const {
      verifyChannel,
      verifyLogs,
      verified,
      entranceChannel,
      rulesChannel,
      copy,
    } = await options.entrance.get(access.guild.id);
    res.json({
      verifyChannel,
      verifyLogs,
      verified,
      entranceChannel,
      rulesChannel,
      copy,
      preview: await options.entrance.preview(access.guild.id),
    });
  });
  router.post("/verification-setup", async (req, res) => {
    const access: Access = res.locals.access;
    requireAccess(access, "configure");
    const entrance = options.entrance;
    requireCondition(entrance, "missing");
    const { guild, actor } = access;
    const base = { confirmed: z.literal(true) };
    const input = z
      .discriminatedUnion("action", [
        z.strictObject({
          ...base,
          action: z.literal("channel"),
          field: z.enum([
            "verifyChannel",
            "entranceChannel",
            "rulesChannel",
            "verifyLogs",
          ]),
          id: z.string().regex(snowflakePattern),
        }),
        z.strictObject({
          ...base,
          action: z.literal("role"),
          id: z.string().regex(snowflakePattern),
        }),
        z.strictObject({
          ...base,
          action: z.literal("publish"),
          language: z.enum(["en", "ru", "az"]),
        }),
        z.strictObject({
          ...base,
          action: z.literal("text"),
          language: z.enum(["en", "ru", "az"]),
          welcome: z.string().trim().max(350),
          rules: z.string().trim().max(350),
          instructions: z.string().trim().max(500),
        }),
      ])
      .parse(req.body);
    if (input.action === "channel")
      await entrance.setChannel(guild, actor, input.field, input.id);
    else if (input.action === "role") {
      requireOwner(access);
      const role = await selectedRole(guild, input.id);
      const bot = guild.members.me;
      requireCondition(
        bot &&
          safeRole(role, true, false) &&
          bot.roles.highest.comparePositionTo(role) > 0 &&
          (actor.id === guild.ownerId ||
            actor.roles.highest.comparePositionTo(role) > 0),
      );
      await entrance.setRole(guild, actor, "verified", role.id);
    } else if (input.action === "publish")
      await entrance.publish(
        guild,
        actor,
        input.language,
        "web:" + res.locals.requestId,
      );
    else
      await entrance.setText(guild, actor, input.language, {
        welcome: input.welcome,
        rules: input.rules,
        instructions: input.instructions,
      });
    res.sendStatus(204);
  });
  router.post("/registration-settings", async (req, res) => {
    const { guild, actor }: Access = res.locals.access;
    requireCondition(registration, "missing");
    const { enabled, reason } = z
      .strictObject({
        enabled: z.boolean(),
        reason: z.string().trim().min(5).max(400),
        confirmed: z.literal(true),
      })
      .parse(req.body);
    await registration.changeSetting(
      guild,
      { guildId: guild.id, userId: actor.id },
      enabled,
      reason,
    );
    res.sendStatus(204);
  });
  router.post("/registrations/confirm", async (req, res) => {
    const { guild, actor }: Access = res.locals.access;
    requireCondition(registration, "missing");
    const { token } = z
      .strictObject({ token: z.string().regex(/^[\w-]{19}$/) })
      .parse(req.body);
    const result = await registration.confirm(
      guild,
      { guildId: guild.id, userId: actor.id },
      token,
    );
    requireCondition(result === "saved", "conflict");
    res.sendStatus(204);
  });
  router.get("/announcements", async (req, res) => {
    const { guild, actor }: Access = res.locals.access;
    const { page } = querySchema.parse(req.query);
    const rows = await announcements.history(guild, actor.id, {}, page);
    res.json(
      pageRows(
        rows.map((row) => ({
          id: row.id,
          name: row.draft.title,
          actorId: row.actorId,
          status: row.status,
          date: row.createdAt,
        })),
        8,
      ),
    );
  });
  router.get("/announcement-destinations", async (_req, res) => {
    const { guild, actor, grants }: Access = res.locals.access;
    requireCondition(
      grants.includes("announcement.publish") ||
        grants.includes("announcement.embed") ||
        grants.includes("announcement.edit"),
    );
    res.json((await announcements.destinations(guild, actor.id)).available);
  });
  router.get("/announcement", async (req, res) => {
    const { guild, actor, grants }: Access = res.locals.access;
    const { id } = z.strictObject({ id: z.uuid() }).parse(req.query);
    const capability = grants.includes("announcement.history")
      ? "announcement.history"
      : grants.includes("announcement.edit")
        ? "announcement.edit"
        : "announcement.delete";
    const row = await announcements.historyDetail(
      guild,
      actor.id,
      id,
      capability,
    );
    res.json({
      id: row.id,
      revision: row.revision,
      channelId: row.channelId,
      status: row.status,
      draft: row.draft,
    });
  });
  router.post("/announcements", async (req, res) => {
    const { guild, actor }: Access = res.locals.access;
    const base = { id: z.uuid(), confirmed: z.literal(true) };
    const input = z
      .union([
        z.strictObject({
          ...base,
          action: z.literal("send").default("send"),
          channelId: z.string().regex(snowflakePattern),
          draft: draftSchema,
        }),
        z.strictObject({
          ...base,
          action: z.literal("edit"),
          publication: z.uuid(),
          revision: z.uuid(),
          draft: draftSchema,
        }),
        z.strictObject({
          ...base,
          action: z.literal("delete"),
          publication: z.uuid(),
          revision: z.uuid(),
        }),
      ])
      .parse(req.body);
    if (input.action === "send") {
      await announcements.execute(guild, actor.id, {
        key: input.id,
        channelId: input.channelId,
        draft: input.draft,
        action: "send",
        allowMass: false,
      });
    } else {
      const cap =
        input.action === "edit" ? "announcement.edit" : "announcement.delete";
      const existing = await announcements.historyDetail(
        guild,
        actor.id,
        input.publication,
        cap,
      );
      requireCondition(existing.revision === input.revision, "conflict");
      await announcements.execute(guild, actor.id, {
        key: input.id,
        channelId: existing.channelId,
        draft: input.action === "edit" ? input.draft : existing.draft,
        action: input.action,
        existing,
        allowMass: false,
      });
    }
    res.sendStatus(204);
  });
  router.get("/announcement-templates", async (req, res) => {
    const access: Access = res.locals.access;
    requireAccess(access, "announcement.templates");
    const { page } = querySchema.parse(req.query);
    const items = await announcements.templates(access.guild.id, page);
    res.json({ items, more: items.length === 14 });
  });
  router.get("/announcement-template", async (req, res) => {
    const { guild, actor }: Access = res.locals.access;
    const { id } = z.strictObject({ id: z.uuid() }).parse(req.query);
    const row = await announcements.template(guild, actor.id, id);
    requireCondition(row, "missing");
    res.json({ id: row.id, name: row.name, draft: row.draft });
  });
  router.post("/announcement-template", async (req, res) => {
    const { guild, actor }: Access = res.locals.access;
    const action = z
      .discriminatedUnion("action", [
        z.strictObject({
          action: z.literal("save"),
          id: z.uuid().optional(),
          name: z.string().trim().min(1).max(80),
          draft: draftSchema,
        }),
        z.strictObject({
          action: z.literal("delete"),
          id: z.uuid(),
          confirmed: z.literal(true),
        }),
      ])
      .parse(req.body);
    if (action.action === "delete") {
      await announcements.deleteTemplate(guild, actor.id, action.id);
      res.sendStatus(204);
    } else {
      const row = await announcements.saveTemplate(
        guild,
        actor.id,
        action.draft,
        action.name,
        action.id,
      );
      res.json({ id: row.id });
    }
  });
  router.get("/automod", async (_req, res) => {
    const { guild, actor }: Access = res.locals.access;
    const { revision, policy } = await automatic.read(guild, {
      guildId: guild.id,
      userId: actor.id,
    });
    res.json({ revision, mode: policy.mode, policy });
  });
  router.post("/automod/policy", async (req, res) => {
    const { guild, actor }: Access = res.locals.access;
    const identity = { guildId: guild.id, userId: actor.id };
    const { revision, section, value } = z
      .strictObject({
        revision: z.number().int().nonnegative(),
        section: z.enum(
          Object.keys(sections) as [
            keyof typeof sections,
            ...(keyof typeof sections)[],
          ],
        ),
        value: z.unknown(),
      })
      .parse(req.body);
    const { policy } = await automatic.read(guild, identity);
    await automatic.save(
      guild,
      identity,
      revision,
      policySchema.parse({ ...policy, [section]: value }),
      section,
    );
    res.sendStatus(204);
  });
  router.get("/automod/stats", async (_req, res) => {
    const { guild, actor }: Access = res.locals.access;
    res.json(
      await automatic.stats(guild, { guildId: guild.id, userId: actor.id }),
    );
  });
  router.get("/automod/incidents", async (req, res) => {
    const { guild, actor }: Access = res.locals.access;
    const { page, id, target, category, evidence } = querySchema
      .pick({ page: true, target: true })
      .extend({
        id: z.uuid().optional(),
        category: z.enum(automodCategories).optional(),
        evidence: z.literal("true").optional(),
      })
      .parse(req.query);
    requireCondition(!evidence || id, "invalid");
    const rows = await automatic.inspect(
      guild,
      { guildId: guild.id, userId: actor.id },
      { page, id, user: target, category },
      !!evidence,
    );
    res.json({
      items: rows.map(({ caseNumber, ...row }) => ({
        ...row,
        caseNumber: caseNumber?.toString(),
      })),
      more: !id && rows.length === 5,
    });
  });
  router.post("/automod/review", async (req, res) => {
    const { guild, actor }: Access = res.locals.access;
    const { id, decision, note } = z
      .strictObject({
        id: z.uuid(),
        decision: z.enum(["confirmed", "false-positive"]),
        note: z.string().trim().max(400),
      })
      .parse(req.body);
    const changed = await automatic.review(
      guild,
      { guildId: guild.id, userId: actor.id },
      id,
      decision,
      decision === "confirmed",
      note,
    );
    requireCondition(changed, "missing");
    res.sendStatus(204);
  });
  router.post("/automod/mode", async (req, res) => {
    const { guild, actor }: Access = res.locals.access;
    const identity = { guildId: guild.id, userId: actor.id };
    const { revision, mode } = z
      .strictObject({
        revision: z.number().int().nonnegative(),
        mode: z.enum(["disabled", "monitor", "active"]),
        confirmed: z.literal(true),
      })
      .parse(req.body);
    const { policy } = await automatic.read(guild, identity);
    await automatic.save(
      guild,
      identity,
      revision,
      policySchema.parse({ ...policy, mode }),
      "mode",
      true,
    );
    res.sendStatus(204);
  });
  router.post("/automod/simulate", async (req, res) => {
    const { guild, actor }: Access = res.locals.access;
    const { text, channel } = z
      .strictObject({
        text: z.string().min(1).max(4000),
        channel: z.string().regex(snowflakePattern),
      })
      .parse(req.body);
    const target = await textChannel(guild, channel);
    requireCondition(target.permissionsFor(actor).has(P.ViewChannel));
    const result = await automatic.simulate(
      guild,
      { guildId: guild.id, userId: actor.id },
      {
        text,
        channel,
        user: actor.id,
        roles: [...actor.roles.cache.keys()],
        ...(target.parentId ? { parent: target.parentId } : {}),
      },
    );
    res.json({
      count: result.matches.length,
      action: result.effectiveAction ?? null,
      mode: result.mode,
    });
  });
  router.get("/audit", async (req, res) => {
    const access: Access = res.locals.access;
    requireAccess(access, "audit.read");
    const { page, target, q, actor, category, from, to, format } =
      auditQuery.parse(req.query);
    requireCondition(!from || !to || new Date(from) <= new Date(to), "invalid");
    const fullRange = format === "csv-range";
    requireCondition(
      !fullRange ||
        (from && to && Date.parse(to) - Date.parse(from) <= 31 * 86_400_000),
      "invalid",
    );
    const exportLimit = fullRange ? 2000 : size;
    const rows = await db
      .select({
        id: auditEvents.id,
        actorId: auditEvents.actorId,
        targetId: auditEvents.targetId,
        action: auditEvents.action,
        status: auditEvents.outcome,
        date: auditEvents.createdAt,
        correlation: auditEvents.correlationId,
        category: auditEvents.category,
        referenceId: auditEvents.referenceId,
      })
      .from(auditEvents)
      .where(
        and(
          eq(auditEvents.guildId, access.guild.id),
          target ? eq(auditEvents.targetId, target) : undefined,
          q ? eq(auditEvents.action, q) : undefined,
          actor ? eq(auditEvents.actorId, actor) : undefined,
          category ? eq(auditEvents.category, category) : undefined,
          from ? gte(auditEvents.createdAt, new Date(from)) : undefined,
          to ? lte(auditEvents.createdAt, new Date(to)) : undefined,
        ),
      )
      .orderBy(desc(auditEvents.createdAt), desc(auditEvents.id))
      .limit(exportLimit + 1)
      .offset(fullRange ? 0 : page * size);
    const result = pageRows(
      rows.map(({ correlation, ...row }) => ({
        ...row,
        source: correlation?.startsWith("web:") ? "web" : null,
      })),
      exportLimit,
    );
    if (format) {
      requireCondition(!fullRange || !result.more, "conflict");
      const cell = (value: string | null) => {
        const text = value ?? "";
        return (
          '"' +
          (/^[\s]*[=+\-@]/.test(text) ? "'" : "") +
          text.replaceAll('"', '""') +
          '"'
        );
      };
      const headers = [
        "id",
        "actorId",
        "targetId",
        "action",
        "category",
        "status",
        "date",
        "source",
        "referenceId",
      ];
      const lines = result.items.map((row) =>
        [
          row.id,
          row.actorId,
          row.targetId,
          row.action,
          row.category,
          row.status,
          row.date.toISOString(),
          row.source,
          row.referenceId,
        ]
          .map(cell)
          .join(","),
      );
      res
        .attachment(
          fullRange ? "prime-audit-range.csv" : "prime-audit-page.csv",
        )
        .type("text/csv")
        .send([headers.join(","), ...lines].join("\r\n") + "\r\n");
      return;
    }
    res.json(result);
  });
  router.get("/audit-event", async (req, res) => {
    const access: Access = res.locals.access;
    requireAccess(access, "audit.read");
    const { id } = z.strictObject({ id: z.uuid() }).parse(req.query);
    const [row] = await db
      .select({
        id: auditEvents.id,
        actorId: auditEvents.actorId,
        targetId: auditEvents.targetId,
        action: auditEvents.action,
        category: auditEvents.category,
        status: auditEvents.outcome,
        date: auditEvents.createdAt,
        referenceId: auditEvents.referenceId,
        correlation: auditEvents.correlationId,
      })
      .from(auditEvents)
      .where(
        and(eq(auditEvents.guildId, access.guild.id), eq(auditEvents.id, id)),
      )
      .limit(1);
    requireCondition(row, "missing");
    const { correlation, ...event } = row;
    res.json({
      ...event,
      source: correlation?.startsWith("web:") ? "web" : null,
    });
  });
  router.get("/staff-directory", async (req, res) => {
    const access: Access = res.locals.access;
    requireOwner(access);
    const { q, page } = querySchema
      .pick({ q: true, page: true })
      .parse(req.query);
    const { guild } = access;
    const accounts = await db
      .select({
        userId: platformStaff.userId,
        title: platformStaff.title,
        status: platformStaff.status,
        web: platformStaff.web,
        bot: platformStaff.bot,
        lastLoginAt: platformStaff.lastLoginAt,
        expiresAt: platformStaff.expiresAt,
      })
      .from(platformStaff)
      .where(eq(platformStaff.guildId, guild.id))
      .orderBy(platformStaff.userId)
      .limit(q ? 0 : size + 1)
      .offset(page * size);
    const people = q
      ? snowflakePattern.test(q)
        ? [await member(guild, q)]
        : [...(await guild.members.search({ query: q, limit: size })).values()]
      : await Promise.all(
          accounts
            .slice(0, size)
            .map((account) => member(guild, account.userId)),
        );
    const items = await Promise.all(
      people
        .filter((person): person is GuildMember => !!person && !person.user.bot)
        .map(async (person) => {
          const authorization = await directory.access(
            options.config,
            guild.id,
            person.id,
            "web",
          );
          return {
            ...profile(person),
            account: q
              ? ((
                  await db
                    .select({
                      title: platformStaff.title,
                      status: platformStaff.status,
                      web: platformStaff.web,
                      bot: platformStaff.bot,
                      lastLoginAt: platformStaff.lastLoginAt,
                      expiresAt: platformStaff.expiresAt,
                    })
                    .from(platformStaff)
                    .where(
                      and(
                        eq(platformStaff.guildId, guild.id),
                        eq(platformStaff.userId, person.id),
                      ),
                    )
                    .limit(1)
                )[0] ?? null)
              : (accounts.find((account) => account.userId === person.id) ??
                null),
            grants: authorization.ok ? authorization.grants : [],
            protected: platformIdentity(options.config, person.id) !== "staff",
            roles: person.roles.cache
              .filter((role) => role.id !== guild.id)
              .map((role) => ({ id: role.id, name: role.name })),
          };
        }),
    );
    res.json({ items, more: !q && accounts.length > size });
  });
  router.get("/staff-activity", async (req, res) => {
    const access: Access = res.locals.access;
    requireOwner(access);
    const { target, page } = querySchema
      .pick({ target: true, page: true })
      .parse(req.query);
    requireCondition(target, "invalid");
    const guild = access.guild.id;
    const [cases, announcements, temporary, events] = await Promise.all([
      db
        .select({ total: count() })
        .from(operations)
        .where(
          and(
            eq(operations.guildId, guild),
            eq(operations.actorId, target),
            isNotNull(operations.caseNumber),
            eq(operations.status, "successful"),
          ),
        ),
      db
        .select({ total: count() })
        .from(announcementRecords)
        .where(
          and(
            eq(announcementRecords.guildId, guild),
            eq(announcementRecords.actorId, target),
            isNotNull(announcementRecords.publishedAt),
          ),
        ),
      db
        .select({ total: count() })
        .from(assignments)
        .where(
          and(eq(assignments.guildId, guild), eq(assignments.actorId, target)),
        ),
      db
        .select({
          id: auditEvents.id,
          action: auditEvents.action,
          status: auditEvents.outcome,
          date: auditEvents.createdAt,
        })
        .from(auditEvents)
        .where(
          and(eq(auditEvents.guildId, guild), eq(auditEvents.actorId, target)),
        )
        .orderBy(desc(auditEvents.createdAt), desc(auditEvents.id))
        .limit(size + 1)
        .offset(page * size),
    ]);
    res.json({
      cases: cases[0]?.total,
      announcements: announcements[0]?.total,
      temporary: temporary[0]?.total,
      ...pageRows(events, size),
    });
  });
  router.get("/staff", async (_req, res) => {
    const access: Access = res.locals.access;
    requireOwner(access);
    res.json({
      items: [],
      more: false,
      capabilities: capabilities.filter(staffCapability),
    });
  });
  router.get("/staff-member-policy", async (req, res) => {
    const access: Access = res.locals.access;
    requireOwner(access);
    const { id } = z
      .strictObject({ id: z.string().regex(snowflakePattern) })
      .parse(req.query);
    const target = await member(access.guild, id);
    requireCondition(target && !target.user.bot, "missing");
    const items = await memberPolicies(access.guild.id, id);
    const authorization = await directory.access(
      options.config,
      access.guild.id,
      id,
      "web",
    );
    res.json({ items, grants: authorization.ok ? authorization.grants : [] });
  });
  router.post("/staff-member-policy", async (req, res) => {
    const access: Access = res.locals.access;
    requireOwner(access);
    const { guild, actor } = access;
    const { id, capability, allowed } = z
      .strictObject({
        id: z.string().regex(snowflakePattern),
        capability: z.enum(capabilities),
        allowed: z.boolean().nullable(),
        confirmed: z.literal(true),
      })
      .parse(req.body);
    requireCondition(
      staffCapability(capability) &&
        platformIdentity(options.config, id) === "staff",
    );
    const target = await member(guild, id);
    requireCondition(target && !target.user.bot, "missing");
    await storage.management.initialize(guild.id);
    await db.transaction(async (tx) => {
      requireCondition(
        (
          await tx
            .select({ id: platformStaff.userId })
            .from(platformStaff)
            .where(
              and(
                eq(platformStaff.guildId, guild.id),
                eq(platformStaff.userId, id),
              ),
            )
            .limit(1)
        ).length,
        "missing",
      );
      if (allowed === null)
        await tx
          .delete(webMemberPolicies)
          .where(
            and(
              eq(webMemberPolicies.guildId, guild.id),
              eq(webMemberPolicies.userId, id),
              eq(webMemberPolicies.capability, capability),
            ),
          );
      else
        await tx
          .insert(webMemberPolicies)
          .values({ guildId: guild.id, userId: id, capability, allowed })
          .onConflictDoUpdate({
            target: [
              webMemberPolicies.guildId,
              webMemberPolicies.userId,
              webMemberPolicies.capability,
            ],
            set: { allowed },
          });
      await tx.insert(auditEvents).values({
        guildId: guild.id,
        actorId: actor.id,
        targetId: id,
        action: "configuration.staff-member",
        category: "command-logs",
        outcome: "successful",
        state: { capability, allowed },
        correlationId: auditCorrelation.getStore(),
      });
    });
    res.sendStatus(204);
  });
  router.get("/settings", async (_req, res) => {
    const access: Access = res.locals.access;
    requireCondition(
      access.grants.includes("configure") ||
        access.grants.includes("announcement.settings"),
    );
    const guild = access.guild.id;
    const general = access.grants.includes("configure");
    const announcement = access.grants.includes("announcement.settings");
    const [logs, destinations] = await Promise.all([
      general ? options.logging?.list(guild) : undefined,
      announcement ? announcements.channels(guild) : undefined,
    ]);
    res.json({
      guild: access.guild.name,
      locale: access.guild.preferredLocale,
      playerDmActions: general ? (options.playerDmActions ?? []) : null,
      logging: logs
        ? { ...logs, categories: [...logCategories, ...autoLogCategories] }
        : null,
      announcement: destinations
        ? { destinations, log: await announcements.logChannel(guild) }
        : null,
    });
  });
  router.post("/settings", async (req, res) => {
    const access: Access = res.locals.access;
    const { guild, actor } = access;
    const id = z.string().regex(snowflakePattern);
    const base = { confirmed: z.literal(true) };
    const action = z
      .discriminatedUnion("action", [
        z.strictObject({
          ...base,
          action: z.literal("announcement-channels"),
          channels: z.array(id).max(25),
        }),
        z.strictObject({
          ...base,
          action: z.literal("announcement-log"),
          channel: id,
        }),
        z.strictObject({
          ...base,
          action: z.literal("logging"),
          category: z.enum([...logCategories, ...autoLogCategories]),
          channel: id.optional(),
          enabled: z.boolean(),
          retentionDays: z.number().int().min(1).max(90),
          language: z.enum(["en", "ru", "az"]),
        }),
      ])
      .parse(req.body);
    if (action.action === "announcement-channels")
      await announcements.setChannels(guild, actor.id, action.channels);
    else if (action.action === "announcement-log")
      await announcements.setLog(guild, actor.id, action.channel);
    else {
      requireAccess(access, "configure");
      const logging = options.logging;
      requireCondition(logging, "missing");
      if (action.channel) {
        const target = await textChannel(guild, action.channel);
        const { staff } = await storage.management.policies(guild.id);
        const cap = action.category.startsWith("automod-")
          ? "automod.history"
          : action.category === "verification-logs"
            ? "verification.logs"
            : "audit.read";
        requireCondition(privateModerationDestination(target, staff, cap));
        await logging.setChannel(guild, actor, action.category, action.channel);
      }
      await logging.configure(guild.id, action.category, {
        enabled: action.enabled,
        retentionDays: action.retentionDays,
        language: action.language,
      });
      await storage.management.audit({
        guildId: guild.id,
        actorId: actor.id,
        ...(action.channel ? { targetId: action.channel } : {}),
        action: "configuration.logs",
        category: "command-logs",
        outcome: "successful",
        state: {
          category: action.category,
          enabled: action.enabled,
          retentionDays: action.retentionDays,
          language: action.language,
        },
      });
    }
    res.sendStatus(204);
  });

  router.use((_req, res) => {
    res.status(404).json({ error: "missing" });
  });
  const handleError: ErrorRequestHandler = (
    error: unknown,
    _req,
    res,
    next,
  ) => {
    if (res.headersSent) {
      next(error);
      return;
    }
    const invalid =
      error instanceof z.ZodError ||
      (error instanceof Error &&
        "status" in error &&
        [400, 413].includes(Number(error.status)));
    const reason = invalid
      ? "invalid"
      : error instanceof Rejection
        ? error.reason
        : "unavailable";
    const code =
      reason === "invalid"
        ? 400
        : reason === "denied"
          ? 403
          : reason === "missing"
            ? 404
            : reason === "unavailable"
              ? 503
              : 409;
    if (code === 503)
      logger.warn(
        { requestId: res.locals.requestId },
        "Management request failed",
      );
    res.status(code).json({ error: reason, requestId: res.locals.requestId });
  };
  router.use(handleError);
  return router;
}
