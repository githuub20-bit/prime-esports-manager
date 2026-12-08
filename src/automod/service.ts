import { applicationDecision } from "../management/web-access-context.js";
import {
  MessageType,
  PermissionFlagsBits as P,
  type Guild,
  type Message,
  type PartialMessage,
} from "discord.js";
import type { Logger } from "pino";
import {
  authorizeStaff,
  destinationChannel,
  member,
  privateModerationDestination,
  requireCondition,
  safeUserText,
} from "../management/discord.js";
import {
  auditEvents,
  logDestinations,
  staffPolicies,
} from "../db/management.js";
import type { LogCategory } from "../logging/events.js";
import {
  createNotifications,
  type NotificationOptions,
} from "../management/notifications.js";
import type { ManagementStore } from "../management/store.js";
import {
  capabilities,
  permitted,
  type Capability,
} from "../management/policy.js";
import { createModeration } from "../management/moderation.js";
import { detect, FloodTracker, type Context, type Match } from "./detect.js";
import { chooseAction, policySchema, type Policy } from "./policy.js";
import { repository, type Incident } from "./repository.js";
import { resolveLanguage } from "../localization.js";

export interface StaffActor {
  readonly guildId: string;
  readonly userId: string;
}

const day = 86_400_000;
const reason = "Prime Tanki eSports automatic moderation";
function escalationFor(policy: Policy, match: Match) {
  if (match.category === "language" || match.reviewOnly) return;
  return [...policy.punishment]
    .sort(
      (a, b) =>
        Number(!!b.category) +
        Number(!!b.severity) -
        (Number(!!a.category) + Number(!!a.severity)),
    )
    .find(
      (item) =>
        (!item.category || item.category === match.category) &&
        (!item.severity || item.severity === match.severity),
    );
}
const reminder = {
  en: "Please follow this channel’s language and the server rules.",
  ru: "Пожалуйста, соблюдайте язык этого канала и правила сервера.",
  az: "Zəhmət olmasa, bu kanalın dilinə və server qaydalarına riayət edin.",
};

function excerpt(text: string) {
  if (!safeUserText(text)) return null;
  return text
    .replace(/https?:\/\/\S+|<[^>]+>|\b\S+@\S+\b/giu, "[…]")
    .replace(/[\p{Cc}\p{Cf}]/gu, " ")
    .slice(0, 240);
}
function context(message: Message<true>, roles: readonly string[]): Context {
  const channel = message.channel;
  return {
    text: message.content,
    channel: channel.id,
    parent: channel.isThread() ? (channel.parentId ?? undefined) : undefined,
    category:
      (channel.isThread() ? channel.parent?.parentId : channel.parentId) ??
      undefined,
    user: message.author.id,
    roles,
    usersMentioned: message.mentions.users.size,
    rolesMentioned: message.mentions.roles.size,
    massMention: message.mentions.everyone,
  };
}

export function createAutoModeration(
  store: ManagementStore,
  guildId: string,
  intent: boolean,
  logger: Logger,
  notices: NotificationOptions,
) {
  const repo = repository(store, guildId);
  const notify = createNotifications(store, logger, notices);
  const moderation = createModeration(store);
  const tracker = new FloodTracker();
  const seen = new Map<string, number>();
  const cooldowns = new Map<string, number>();
  const jobs = new Set<string>();
  let cache: Awaited<ReturnType<typeof repo.load>> | undefined;
  let cachedUntil = 0;
  let loading: ReturnType<typeof repo.load> | undefined;
  let generation = 0;
  let paused = false;
  let mutating = false;
  const remember = (map: Map<string, number>, key: string, until: number) => {
    map.delete(key);
    map.set(key, until);
    if (map.size > 4000) map.delete(map.keys().next().value!);
  };
  const invalidate = () => {
    generation++;
    cachedUntil = 0;
    loading = undefined;
  };
  async function policy() {
    if (cache && cachedUntil > Date.now()) return cache;
    if (!loading) {
      const version = generation;
      loading = repo
        .load()
        .then((current) => {
          if (generation === version) {
            cache = current;
            cachedUntil = Date.now() + 10_000;
          }
          return current;
        })
        .finally(() => {
          if (generation === version) loading = undefined;
        });
    }
    return loading;
  }

  async function authorize(
    guild: Guild,
    actor: StaffActor,
    capability: Capability,
  ) {
    requireCondition(
      guild.id === guildId &&
        actor.guildId === guildId &&
        actor.userId !== guild.client.user.id,
    );
    const policies = await store.policies(guildId);
    return authorizeStaff(guild, actor.userId, policies.staff, capability);
  }

  async function process(input: Message | PartialMessage) {
    if (!intent || paused || input.guildId !== guildId || jobs.size >= 16)
      return;
    const job = input.id;
    if (jobs.has(job)) return;
    jobs.add(job);
    const version = generation;
    try {
      const current = await policy();
      if (
        current.policy.mode === "disabled" ||
        paused ||
        generation !== version
      )
        return;
      const message = input.partial ? await input.fetch() : input;
      if (
        !message.inGuild() ||
        message.author.bot ||
        message.webhookId ||
        message.system ||
        ![MessageType.Default, MessageType.Reply].includes(message.type) ||
        !message.content
      )
        return;
      const event =
        message.id +
        ":" +
        (message.editedTimestamp ?? message.createdTimestamp);
      if ((seen.get(event) ?? 0) > Date.now()) return;
      const player =
        message.member ?? (await member(message.guild, message.author.id));
      if (!player) return;
      const data = context(message, [...player.roles.cache.keys()]);
      const first = detect(current.policy, data);
      const spamExempt = first.exemptions.some(
        (value) => value === "channel-scope" || value.startsWith("spam:"),
      );
      const flood =
        current.policy.rules.spam.enabled &&
        !spamExempt &&
        tracker.observe(data, message.id, current.policy.spam);
      const detection =
        flood && !first.matches.some((match) => match.category === "spam")
          ? detect(current.policy, data, true)
          : first;
      const active = current.policy.mode === "active";
      const bot = message.guild.members.me;
      const permissions = bot ? message.channel.permissionsFor(bot) : null;
      const eligible =
        bot &&
        player.id !== message.guild.ownerId &&
        !player.permissions.has(P.Administrator) &&
        bot.roles.highest.comparePositionTo(player.roles.highest) > 0 &&
        permissions?.has(P.ViewChannel);
      const permittedMatches = detection.matches.filter(({ action }) => {
        if (!active || action === "review" || action === "log") return true;
        if (!eligible) return false;
        if (action.startsWith("delete") && !permissions?.has(P.ManageMessages))
          return false;
        if (action.endsWith("timeout") && !player.moderatable) return false;
        if (
          action === "channel" &&
          !permissions?.has(
            message.channel.isThread()
              ? P.SendMessagesInThreads
              : P.SendMessages,
          )
        )
          return false;
        return true;
      });
      const selected =
        chooseAction(permittedMatches) ?? chooseAction(detection.matches);
      if (!selected) {
        remember(seen, event, Date.now() + 120_000);
        return;
      }
      if (paused || generation !== version) return;
      const blocked = active && !permittedMatches.length;
      const escalation = escalationFor(current.policy, selected);
      const evidence = current.policy.settings.evidenceDays
        ? excerpt(message.content)
        : null;
      const claim = await repo.claim(
        current.revision,
        {
          messageId: message.id,
          channelId: message.channelId,
          userId: player.id,
          matches: detection.matches,
          severity: selected.severity,
          action: active ? selected.action : "review",
          status: "processing",
          point: active && !blocked && !!eligible && !!escalation,
          evidence,
          evidenceUntil: evidence
            ? new Date(Date.now() + current.policy.settings.evidenceDays * day)
            : null,
        },
        escalation,
      );
      if (!claim) return;
      remember(seen, event, Date.now() + 120_000);
      const row = claim.row;
      const changes: Partial<Incident> = {
        status: blocked ? "failed" : active ? "recorded" : "monitored",
      };
      if (active && !blocked && !["log", "review"].includes(row.action)) {
        try {
          const fresh = await repo.load();
          await message.guild.roles.fetch();
          const target = await member(message.guild, player.id);
          const bot = message.guild.members.me;
          const confirmed =
            target &&
            detect(
              fresh.policy,
              context(message, [...target.roles.cache.keys()]),
              flood,
            );
          const channel = await message.guild.channels.fetch(
            message.channelId,
            { force: true },
          );
          const permissions =
            bot && channel?.isTextBased() ? channel.permissionsFor(bot) : null;
          const viable = (match: Match) =>
            confirmed &&
            confirmed.matches.some((next) => next.category === match.category);
          const safe = () =>
            requireCondition(!paused && generation === version);
          safe();
          requireCondition(
            fresh.revision === current.revision &&
              fresh.policy.mode === "active" &&
              viable(selected) &&
              target &&
              bot &&
              target.id !== message.guild.ownerId &&
              !target.user.bot &&
              !target.permissions.has(P.Administrator) &&
              bot.roles.highest.comparePositionTo(target.roles.highest) > 0 &&
              permissions &&
              permissions.has(P.ViewChannel),
          );
          const action = row.action;
          const seconds = claim.step?.seconds ?? selected.seconds;
          if (action.endsWith("timeout")) requireCondition(target.moderatable);
          if (action.startsWith("delete")) {
            requireCondition(
              permissions.has(P.ManageMessages) && message.deletable,
            );
            safe();
            await message.delete();
            changes.deleted = true;
          }
          const kind = action.endsWith("warn")
            ? "warn"
            : action.endsWith("timeout")
              ? "timeout"
              : undefined;
          if (kind) {
            safe();
            const result = await moderation.automatic(message.guild, target, {
              kind,
              reason,
              incidentId: row.id,
              channelId: message.channelId,
              seconds,
              stillEnabled: safe,
            });
            if (result) {
              changes.operationId = result.id;
              changes.caseNumber = String(result.caseNumber);
              changes.warned = kind === "warn";
              changes.timedOut = kind === "timeout";
              await notify(message.guild, {
                ...result,
                completedAt: result.updatedAt,
                automatic: {
                  category: selected.category,
                  deleted: changes.deleted ?? false,
                },
              });
            } else changes.status = "timeout-preserved";
          }
          if (action === "channel" || action === "dm") {
            const now = Date.now();
            const userKey = "u:" + target.id;
            const channelKey = "c:" + message.channelId;
            if (
              (cooldowns.get(userKey) ?? 0) > now ||
              (cooldowns.get(channelKey) ?? 0) > now
            ) {
              changes.status = "cooldown";
            } else {
              remember(
                cooldowns,
                userKey,
                now +
                  (fresh.policy.settings.reminderUsers?.[target.id] ??
                    fresh.policy.settings.reminderUserSeconds) *
                    1000,
              );
              remember(
                cooldowns,
                channelKey,
                now +
                  (fresh.policy.settings.reminderChannels?.[
                    message.channelId
                  ] ?? fresh.policy.settings.reminderChannelSeconds) *
                    1000,
              );
              safe();
              if (action === "dm") {
                const outcome = await notify(message.guild, {
                  id: row.id,
                  actorId: bot.id,
                  targetId: target.id,
                  kind: "automod.reminder",
                  caseNumber: null,
                  expiresAt: null,
                  data: { channelId: message.channelId },
                  automatic: { category: selected.category, deleted: false },
                });
                changes.status = outcome === "sent" ? "applied" : "failed";
              } else {
                const language = resolveLanguage(
                  await notices.getLanguage(guildId, target.id),
                  notices.defaultLanguage,
                );
                safe();
                requireCondition(
                  channel?.isSendable() &&
                    permissions.has(
                      channel.isThread()
                        ? P.SendMessagesInThreads
                        : P.SendMessages,
                    ),
                );
                const sent = await channel.send({
                  content:
                    fresh.policy.settings.reminderText?.[language] ??
                    reminder[language],
                  allowedMentions: { parse: [] },
                  nonce: row.id.replaceAll("-", "").slice(0, 24),
                  enforceNonce: true,
                });
                const delay = fresh.policy.settings.reminderDeleteSeconds;
                if (delay)
                  setTimeout(
                    () => void sent.delete().catch(() => undefined),
                    delay * 1000,
                  ).unref();
              }
            }
          }
          if (action === "delete")
            await notify(message.guild, {
              id: row.id,
              actorId: bot.id,
              targetId: target.id,
              kind: "automod.delete",
              caseNumber: null,
              expiresAt: null,
              data: { channelId: message.channelId },
              automatic: { category: selected.category, deleted: true },
            });
          if (changes.status === "recorded") changes.status = "applied";
        } catch {
          changes.status =
            changes.deleted || changes.warned || changes.timedOut
              ? "partial"
              : "failed";
        }
      }
      const category =
        changes.status === "failed" || changes.status === "partial"
          ? "automod-failure-logs"
          : changes.warned || changes.timedOut
            ? "automod-punishment-logs"
            : changes.deleted
              ? "automod-deletion-logs"
              : selected.category === "language"
                ? "automod-language-logs"
                : selected.category === "spam"
                  ? "automod-spam-logs"
                  : selected.category === "links"
                    ? "automod-link-logs"
                    : "automod-logs";
      await repo.finish(row.id, changes, {
        guildId,
        actorId: message.client.user.id,
        targetId: player.id,
        action: "automod.incident",
        category,
        outcome: changes.status ?? "uncertain",
        referenceId: row.id,
        state: {
          channelId: message.channelId,
          categories: detection.matches.map((item) => item.category).join(", "),
          severity: selected.severity,
          attempted: row.action,
          caseNumber: changes.caseNumber ?? null,
          confidence: selected.confidence ?? null,
          deleted: changes.deleted ?? false,
        },
      });
    } catch {
      logger.warn(
        { messageId: input.id },
        "Auto Moderation event could not be completed",
      );
    } finally {
      jobs.delete(job);
    }
  }

  return {
    intent,
    authorize,
    process,
    async read(guild: Guild, actor: StaffActor) {
      const staff = await authorize(guild, actor, "automod.view");
      const { revision, policy } = await repo.load();
      const { staff: policies } = await store.policies(guildId);
      const canReadWords =
        applicationDecision(guild.id, staff.id, "automod.words") ??
        permitted(
          staff.id === guild.ownerId,
          staff.permissions.has(P.Administrator),
          new Set(staff.roles.cache.keys()),
          policies,
          "automod.words",
        );
      return {
        revision,
        policy: canReadWords ? policy : { ...policy, words: [] },
      };
    },
    async save(
      guild: Guild,
      actor: StaffActor,
      expected: number,
      updated: Policy,
      section: string,
      confirm = false,
    ) {
      const capabilities: Record<string, Capability> = {
        mode: "automod.mode",
        words: "automod.words",
        language: "automod.language",
        rules: "automod.rules",
        spam: "automod.rules",
        links: "automod.rules",
        mentions: "automod.rules",
        channels: "automod.rules",
        settings: "automod.rules",
        exemptions: "automod.exemptions",
        punishment: "automod.punishment",
      };
      const cap = capabilities[section];
      requireCondition(cap && Object.hasOwn(capabilities, section));
      const staff = await authorize(guild, actor, cap);
      if (section === "mode" && updated.mode === "active")
        requireCondition(
          staff.id === guild.ownerId || staff.permissions.has(P.Administrator),
        );
      requireCondition(!mutating, "conflict");
      mutating = true;
      try {
        if (section === "mode" && updated.mode === "disabled") {
          paused = true;
          invalidate();
        }
        const current = await repo.load();
        requireCondition(
          current.revision === expected ||
            (section === "mode" && updated.mode === "disabled"),
          "conflict",
        );
        const key = section as keyof Policy;
        const next = policySchema.parse({
          ...current.policy,
          [key]: updated[key],
        });
        if (section === "settings") {
          requireCondition(
            Object.values(next.settings.reminderText ?? {}).every(
              (text) => !text || safeUserText(text),
            ),
            "invalid",
          );
        }
        requireCondition(
          section !== "mode" || next.mode !== "active" || (confirm && intent),
          "confirmationInvalid",
        );
        invalidate();
        requireCondition(
          await repo.save(current.revision, next, actor.userId, section),
          "conflict",
        );
        if (section === "mode") paused = next.mode === "disabled";
        invalidate();
      } finally {
        mutating = false;
      }
    },
    async inspect(
      guild: Guild,
      actor: StaffActor,
      filter: Parameters<typeof repo.history>[0],
      evidence: boolean,
    ) {
      await authorize(guild, actor, "automod.history");
      if (evidence) await authorize(guild, actor, "automod.evidence");
      return repo.history(filter, evidence);
    },
    async review(
      guild: Guild,
      actor: StaffActor,
      id: string,
      decision: "confirmed" | "false-positive",
      point: boolean,
      note: string,
    ) {
      await authorize(guild, actor, "automod.review");
      requireCondition(safeUserText(note) && note.length <= 400, "invalid");
      return repo.review(id, decision, point, actor.userId, note);
    },
    async simulate(
      guild: Guild,
      actor: StaffActor,
      sample: Context,
      only?: Match["category"],
    ) {
      await authorize(guild, actor, "automod.simulate");
      const { policy } = await repo.load();
      const result = detect(policy, sample, false, only);
      const selected = chooseAction(result.matches);
      const escalation = selected && escalationFor(policy, selected);
      const step =
        escalation && (await repo.previewEscalation(sample.user, escalation));
      return {
        ...result,
        mode: policy.mode,
        action: step?.action ?? selected?.action,
        effectiveAction:
          selected && policy.mode !== "disabled"
            ? policy.mode === "monitor"
              ? ("review" as const)
              : (step?.action ?? selected.action)
            : undefined,
        escalationThreshold: step?.count,
      };
    },
    async stats(guild: Guild, actor: StaffActor) {
      await authorize(guild, actor, "automod.view");
      return repo.stats();
    },
    async setLog(
      guild: Guild,
      actor: StaffActor,
      category: LogCategory,
      id: string,
    ) {
      const staff = await authorize(guild, actor, "automod.logs");
      requireCondition(category.startsWith("automod-"), "invalid");
      const channel = id
        ? await destinationChannel(guild, staff, id)
        : undefined;
      requireCondition(
        !channel ||
          privateModerationDestination(
            channel,
            (await store.policies(guildId)).staff,
          ),
        "invalid",
      );
      await store.initialize(guildId);
      await store.db.transaction(async (tx) => {
        const channelId = channel?.id ?? "";
        await tx
          .insert(logDestinations)
          .values({ guildId, category, channelId })
          .onConflictDoUpdate({
            target: [logDestinations.guildId, logDestinations.category],
            set: { channelId },
          });
        await tx.insert(auditEvents).values({
          guildId,
          actorId: staff.id,
          category: "automod-config-logs",
          action: "automod.configuration",
          outcome: "saved",
          state: { category, channelId: channel?.id ?? null },
        });
      });
    },
    async delegate(
      guild: Guild,
      actor: StaffActor,
      roleId: string,
      capability: string,
      allowed: boolean,
    ) {
      const staff = await authorize(guild, actor, "configure");
      const role = await guild.roles.fetch(roleId, { force: true });
      requireCondition(
        role &&
          !role.managed &&
          role.id !== guildId &&
          !staff.roles.cache.has(role.id) &&
          (staff.id === guild.ownerId ||
            staff.roles.highest.comparePositionTo(role) > 0) &&
          capability.startsWith("automod.") &&
          capabilities.some((item) => item === capability),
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
          category: "automod-config-logs",
          action: "automod.configuration",
          outcome: "saved",
          state: { roleId, capability, allowed },
        });
      });
    },
    cleanup: repo.cleanup,
  };
}
export type AutoModeration = ReturnType<typeof createAutoModeration>;
