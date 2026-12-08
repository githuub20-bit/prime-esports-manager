import { applicationDecision } from "./web-access-context.js";
import type { MutationInput } from "../panel/session.js";
import {
  assignmentActions,
  assignedRoleActions,
  includesAction,
  mutationCaps,
  type PanelMutation,
} from "../panel/actions.js";
import { and, desc, eq, inArray, isNotNull } from "drizzle-orm";
import {
  ActionRowBuilder,
  ModalBuilder,
  LabelBuilder,
  TextInputBuilder,
  TextInputStyle,
  MessageFlags,
  type ModalSubmitInteraction,
  ButtonBuilder,
  ButtonStyle,
  DiscordAPIError,
  EmbedBuilder,
  PermissionFlagsBits as P,
  type ButtonInteraction,
  type ChatInputCommandInteraction,
  type Guild,
  type GuildMember,
  type UserSelectMenuInteraction,
  type RoleSelectMenuInteraction,
} from "discord.js";
import type { Logger } from "pino";
import { auditCorrelation } from "./audit-context.js";
import {
  assignments,
  auditEvents,
  logDestinations,
  operations,
  rolePolicies,
  staffPolicies,
} from "../db/management.js";
import { errorDetails } from "../logger.js";
import type { Language } from "../localization.js";
import { createAudit, categories } from "./audit.js";
import {
  actionNoticeMs,
  errorNoticeMs,
  expireReply,
} from "../discord/cleanup.js";
import {
  createNotifications,
  type NotificationOptions,
} from "./notifications.js";
import {
  authorizeStaff,
  member,
  requireCondition,
  Rejection,
  safeUserText,
  snowflakePattern,
  destinationChannel,
  selectedRole,
  uuidPattern,
} from "./discord.js";
import {
  formatDuration,
  parseDuration,
  temporaryMaximum,
  timeoutMaximum,
} from "./duration.js";
import {
  channelActions,
  confirmations,
  createModeration,
  moderationActions,
  moderationCapability,
} from "./moderation.js";
import {
  capabilities,
  permitted,
  nativePermissions,
  safeRole,
  type Capability,
} from "./policy.js";
import { t } from "../localization/suite.js";
import { ui } from "../localization/workflows.js";
import { eventTitle } from "../logging/labels.js";
import { caseModalId } from "./panel.js";
import { createRoles, roleSubject } from "./roles.js";
import { pageSize, type ManagementStore, type Operation } from "./store.js";
import { stateLabel, timestamp, wording } from "./text.js";
import {
  commandLabel,
  managementCommands,
  type ManagementCommandName,
} from "./commands.js";

const readRole = ["info", "list", "history"];
const readTemporary = ["active", "temporary"];
const temporaryPageFilter = /^(?:-|[1-9]\d{16,19}),(?:-|[1-9]\d{16,19}),[01]$/;
const roleActions = ["add", "remove", "temp", "extend", "shorten", "cancel"];
const roleKinds = [...roleActions];
const reads = ["warnings", "history", "case"];
const temporal = ["temp", "extend", "shorten", "cancel"];
type PageType =
  "roles" | "warnings" | "history" | "active" | "temporary" | "audit";
type Input =
  | ChatInputCommandInteraction
  | ButtonInteraction
  | UserSelectMenuInteraction
  | RoleSelectMenuInteraction
  | ModalSubmitInteraction;

function can(
  actor: GuildMember,
  policies: Awaited<ReturnType<ManagementStore["policies"]>>,
) {
  return (capability: Capability) =>
    applicationDecision(actor.guild.id, actor.id, capability) ??
    permitted(
      actor.id === actor.guild.ownerId,
      actor.permissions.has(P.Administrator),
      new Set(actor.roles.cache.keys()),
      policies.staff,
      capability,
    );
}

function operationText(row: Operation, language: Language) {
  const number = row.caseNumber ? "#" + row.caseNumber + " " : "";
  const label = moderationActions.some((action) => action === row.kind)
    ? commandLabel(row.kind as ManagementCommandName, language)
    : eventTitle(language, row.kind);
  return (
    number +
    label +
    " · " +
    stateLabel(language, row.status) +
    " · " +
    timestamp(row.createdAt) +
    "\n" +
    wording(language, "target") +
    ": " +
    row.targetId +
    " · " +
    wording(language, "actor") +
    ": " +
    row.actorId +
    "\n" +
    wording(language, "reason") +
    ": " +
    row.reason +
    (row.expiresAt && row.status !== "pending"
      ? "\n" + wording(language, "expires") + ": " + timestamp(row.expiresAt)
      : "") +
    (row.data.duration !== undefined
      ? "\n" +
        wording(language, "duration") +
        ": " +
        formatDuration(row.data.duration, language)
      : "") +
    (row.result?.startsWith("deleted:")
      ? "\n" + (t(language, "deleted") + ": ") + row.result.slice(8)
      : "")
  );
}

function pageCapability(kind: PageType): Capability {
  if (kind === "roles") return "roles.read";
  if (kind === "audit") return "audit.read";
  if (kind === "active" || kind === "temporary") return "temporary.read";
  return "moderation.read";
}

export function createManagement(
  store: ManagementStore,
  logger: Logger,
  notificationOptions?: NotificationOptions,
) {
  const audit = createAudit(store, logger);
  const notify = createNotifications(store, logger, notificationOptions);
  const roles = createRoles(store, audit, logger, notify);
  const moderation = createModeration(store, audit);

  async function context(interaction: Input) {
    const guild = interaction.guild;
    requireCondition(guild && guild.id === interaction.guildId);
    const policies = await store.policies(guild.id);
    return { guild, policies };
  }

  async function guard(
    interaction: Input,
    language: Language,
    execute: () => Promise<unknown>,
    panelAction?: PanelMutation,
  ) {
    try {
      await execute();
    } catch (error) {
      if (!(error instanceof Rejection)) {
        if (!panelAction || !(error instanceof DiscordAPIError)) throw error;
        const code = Number(error.code);
        const key =
          code === 10007
            ? "unavailableUser"
            : code === 10011
              ? "unavailableRole"
              : code === 10003
                ? "unavailableChannel"
                : [50001, 50013].includes(code)
                  ? "moderationDenied"
                  : undefined;
        if (!key) throw error;
        await interaction.editReply({
          content: ui(language, key),
          components: [],
          embeds: [],
        });
        expireReply(() => interaction.deleteReply(), errorNoticeMs);
        return;
      }
      if (error.reason === "denied" || error.reason === "confirmationInvalid") {
        logger.warn(
          {
            guildId: interaction.guildId,
            actorId: interaction.user.id,
            interactionId: interaction.id,
          },
          "Management authorization rejected",
        );
        if (interaction.guild) {
          try {
            await audit(
              interaction.guild,
              {
                actorId: interaction.user.id,
                action: "management.authorization",
                category: "command-logs",
                outcome: "denied",
                correlationId: interaction.id,
              },
              language,
            );
          } catch (auditError) {
            logger.error(
              errorDetails(auditError),
              "Could not persist authorization outcome",
            );
          }
        }
      }
      const content =
        panelAction && error.reason === "denied"
          ? ui(
              language,
              roleKinds.includes(panelAction)
                ? "cannotManage"
                : "moderationDenied",
            )
          : wording(language, error.reason);
      if (interaction.deferred || interaction.replied)
        await interaction.editReply({ embeds: [], content, components: [] });
      else await interaction.reply({ content, flags: MessageFlags.Ephemeral });
      expireReply(() => interaction.deleteReply(), errorNoticeMs);
    }
  }

  async function showPage(
    interaction: Input,
    language: Language,
    kind: PageType,
    target: string,
    page: number,
  ) {
    const { guild, policies } = await context(interaction);
    await authorizeStaff(
      guild,
      interaction.user.id,
      policies.staff,
      pageCapability(kind),
    );
    let lines: string[];
    if (kind === "audit") {
      const rows = await store.db
        .select()
        .from(auditEvents)
        .where(eq(auditEvents.guildId, guild.id))
        .orderBy(desc(auditEvents.createdAt), desc(auditEvents.id))
        .limit(pageSize + 1)
        .offset(page * pageSize);
      lines = rows.map(
        (row) =>
          eventTitle(language, row.action) +
          " · " +
          stateLabel(
            language,
            row.delivery.startsWith("notification_")
              ? row.delivery.slice("notification_".length)
              : row.outcome,
          ) +
          " · " +
          timestamp(row.createdAt) +
          "\n" +
          row.id +
          " · " +
          row.actorId +
          " · " +
          (row.targetId ?? "—"),
      );
    } else if (kind === "active" || kind === "temporary") {
      const [userFilter, roleFilter, history] = target.split(",");
      const filters =
        history === "1"
          ? []
          : [
              inArray(assignments.status, [
                "active",
                "pending",
                "processing",
                "uncertain",
              ]),
            ];
      if (userFilter && snowflakePattern.test(userFilter))
        filters.push(eq(assignments.userId, userFilter));
      if (roleFilter && snowflakePattern.test(roleFilter))
        filters.push(eq(assignments.roleId, roleFilter));
      const rows = await store.temporary(guild.id, filters, page);
      lines = rows.map(
        (row) =>
          row.id +
          " · " +
          stateLabel(language, row.status) +
          "\n" +
          row.userId +
          " · " +
          row.roleId +
          " · " +
          timestamp(row.expiresAt) +
          (row.status === "active"
            ? " · <t:" + Math.floor(row.expiresAt.getTime() / 1000) + ":R>"
            : "") +
          "\n" +
          row.reason,
      );
    } else {
      const filters = [eq(operations.targetId, target)];
      if (kind === "roles") filters.push(inArray(operations.kind, roleKinds));
      else filters.push(isNotNull(operations.caseNumber));
      if (kind === "warnings") filters.push(eq(operations.kind, "warn"));
      lines = (await store.operationPage(guild.id, filters, page)).map((row) =>
        operationText(row, language),
      );
    }
    const embed = new EmbedBuilder()
      .setColor(0x2458b3)
      .setTitle(
        wording(
          language,
          kind === "audit"
            ? "audit"
            : kind === "temporary" || kind === "active"
              ? "temporary"
              : "history",
        ),
      )
      .setDescription(
        lines.slice(0, pageSize).join("\n\n").slice(0, 4000) ||
          wording(language, "missing"),
      )
      .setFooter({ text: "Prime Tanki eSports · " + (page + 1) });
    const row = new ActionRowBuilder<ButtonBuilder>();
    const button = (direction: "previous" | "next", index: number) =>
      new ButtonBuilder()
        .setCustomId(
          ["prime", "page", kind, target, index, interaction.user.id].join(":"),
        )
        .setLabel(wording(language, direction))
        .setStyle(ButtonStyle.Secondary);
    if (page > 0) row.addComponents(button("previous", page - 1));
    if (lines.length > pageSize && page < 10000)
      row.addComponents(button("next", page + 1));
    await interaction.editReply({
      embeds: [embed],
      components: row.components.length ? [row] : [],
    });
  }

  async function showCase(
    interaction: ChatInputCommandInteraction | ModalSubmitInteraction,
    guild: Guild,
    language: Language,
    id: string,
  ) {
    requireCondition(
      /^[1-9]\d{0,18}$/.test(id) && BigInt(id) <= 9223372036854775807n,
      "invalid",
    );
    const [row] = await store.operationPage(guild.id, [
      eq(operations.caseNumber, BigInt(id)),
    ]);
    requireCondition(row, "missing");
    await interaction.editReply({
      content: operationText(row, language),
      allowedMentions: { parse: [] },
    });
  }

  async function showRole(
    interaction: ChatInputCommandInteraction | RoleSelectMenuInteraction,
    guild: Guild,
    roleId: string,
    policies: Awaited<ReturnType<ManagementStore["policies"]>>,
  ) {
    const role = await guild.roles.fetch(roleId, { force: true });
    requireCondition(role && role.guild.id === guild.id, "invalid");
    const eligible = policies.roles.some(
      (item) => item.roleId === role.id && item.assignable,
    );
    await interaction.editReply({
      content:
        role.name +
        " · " +
        role.id +
        (safeRole(role, eligible, policies.protectedRoles.has(role.id))
          ? " · ✓"
          : " · ×"),
      allowedMentions: { parse: [] },
    });
  }

  async function configuration(
    interaction: ChatInputCommandInteraction,
    language: Language,
    guild: Guild,
    actor: GuildMember,
  ) {
    const sub = interaction.options.getSubcommand();
    const group = interaction.options.getSubcommandGroup();
    await store.initialize(guild.id);
    const role = interaction.options.getRole("role");
    const selected = role
      ? await guild.roles.fetch(role.id, { force: true })
      : null;
    if (role)
      requireCondition(
        selected &&
          selected.guild.id === guild.id &&
          selected.id !== guild.id &&
          !selected.managed,
        "invalid",
      );
    let message: string = wording(language, "done");
    let announcementChange:
      { capability: string; allowed: boolean } | undefined;
    if (group === "logs") {
      if (sub === "view") {
        const destinations = await store.db
          .select()
          .from(logDestinations)
          .where(eq(logDestinations.guildId, guild.id));
        message = categories
          .map(
            (category) =>
              category +
              ": " +
              (destinations.find((item) => item.category === category)
                ?.channelId ?? "—"),
          )
          .join("\n");
      } else {
        const category = interaction.options.getString(
          "category",
          true,
        ) as (typeof categories)[number];
        requireCondition(categories.includes(category), "invalid");
        if (sub === "set") {
          const choice = interaction.options.getChannel("channel", true);
          const channel = await destinationChannel(guild, actor, choice.id);
          message = `${t(language, "logChannelSaved")} · <#${channel.id}>`;
          await store.db
            .insert(logDestinations)
            .values({ guildId: guild.id, category, channelId: channel.id })
            .onConflictDoUpdate({
              target: [logDestinations.guildId, logDestinations.category],
              set: { channelId: channel.id },
            });
        } else {
          requireCondition(
            await store.destination(guild.id, category),
            "missing",
          );
          const event = await audit(
            guild,
            {
              actorId: actor.id,
              category,
              action: "configuration.test",
              outcome: "successful",
              correlationId: interaction.id,
            },
            language,
          );
          const [delivery] = await store.db
            .select({ status: auditEvents.delivery })
            .from(auditEvents)
            .where(
              and(
                eq(auditEvents.guildId, guild.id),
                eq(auditEvents.id, event.id),
              ),
            );
          await interaction.editReply(
            delivery?.status === "sent" ? message : wording(language, "failed"),
          );
          return;
        }
      }
    } else if (sub === "staff") {
      const capability = interaction.options.getString("capability");
      const allowed = interaction.options.getBoolean("allow");
      if (!selected && capability === null && allowed === null) {
        const { staff } = await store.policies(guild.id);
        message =
          staff
            .map(
              (item) =>
                item.roleId +
                " · " +
                item.capability +
                " · " +
                (item.allowed ? "✓" : "×"),
            )
            .join("\n") || wording(language, "missing");
      } else {
        requireCondition(
          selected &&
            capability &&
            capability !== "configure" &&
            capabilities.some((item) => item === capability) &&
            allowed !== null,
          "invalid",
        );
        await setStaffPolicy(guild.id, selected.id, capability, allowed);
        if (capability.startsWith("announcement."))
          announcementChange = { capability, allowed };
      }
    } else if (sub === "roles") {
      const assignable = interaction.options.getBoolean("assignable");
      const protectedRole = interaction.options.getBoolean("protected");
      if (!selected && assignable === null && protectedRole === null) {
        const { roles: policies } = await store.policies(guild.id);
        message =
          policies
            .map(
              (item) =>
                item.roleId +
                " · " +
                (item.assignable ? "✓" : "×") +
                " · " +
                (item.protected ? "✓" : "×"),
            )
            .join("\n") || wording(language, "missing");
      } else {
        requireCondition(
          selected &&
            assignable !== null &&
            protectedRole !== null &&
            (!assignable || safeRole(selected, true, protectedRole)),
          "invalid",
        );
        const { staff } = await store.policies(guild.id);
        requireCondition(
          !assignable || !staff.some((policy) => policy.roleId === selected.id),
          "invalid",
        );
        await store.db
          .insert(rolePolicies)
          .values({
            guildId: guild.id,
            roleId: selected.id,
            assignable,
            protected: protectedRole,
          })
          .onConflictDoUpdate({
            target: [rolePolicies.guildId, rolePolicies.roleId],
            set: { assignable, protected: protectedRole },
          });
      }
    }
    if (
      message === wording(language, "done") ||
      (group === "logs" && sub === "set")
    )
      await audit(
        guild,
        {
          actorId: actor.id,
          targetId: selected?.id ?? guild.id,
          category: announcementChange ? "announcement-logs" : "command-logs",
          action: announcementChange
            ? "announcement.permissions"
            : "configuration." + (group ? group + "." : "") + sub,
          ...(announcementChange ? { state: announcementChange } : {}),
          outcome: "successful",
          correlationId: interaction.id,
        },
        language,
      );
    await interaction.editReply({
      content: message.slice(0, 1950),
      allowedMentions: { parse: [] },
    });
  }

  async function setStaffPolicy(
    guildId: string,
    roleId: string,
    capability: string,
    allowed: boolean,
    writer: Pick<ManagementStore["db"], "insert"> = store.db,
  ) {
    await writer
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
  }

  async function execute(
    guild: Guild,
    actor: GuildMember,
    operation: Operation,
    language: Language,
    roleId?: string,
    assignmentId?: string,
  ) {
    const policies = await store.policies(guild.id);
    const category = roleKinds.includes(operation.kind)
      ? "role-logs"
      : "moderation-logs";
    let snapshot: Record<string, string> = {};
    const event = {
      actorId: actor.id,
      targetId: operation.targetId,
      reason: operation.reason,
      action: operation.kind,
      category,
      referenceId: operation.id,
      correlationId: operation.interactionId,
    };
    try {
      if (
        ["slowmode", "lock", "unlock"].includes(operation.kind) &&
        applicationDecision(guild.id, actor.id, "channels.manage") === false
      )
        await authorizeStaff(
          guild,
          actor.id,
          policies.staff,
          "channels.manage",
        );
      actor = await authorizeStaff(
        guild,
        actor.id,
        policies.staff,
        category === "moderation-logs"
          ? moderationCapability(operation.kind)
          : temporal.includes(operation.kind)
            ? "temporary.write"
            : "roles.write",
      );
      if (["kick", "ban", "unban"].includes(operation.kind)) {
        const banned =
          operation.kind === "unban"
            ? await guild.bans.fetch(operation.targetId)
            : null;
        const target = banned ? null : await member(guild, operation.targetId);
        const user = banned?.user ?? target?.user;
        if (user) {
          snapshot = {
            targetUsername: user.username,
            targetAvatar: target?.displayAvatarURL() ?? user.displayAvatarURL(),
            ...(target ? { targetDisplayName: target.displayName } : {}),
          };
        }
      }
      await store.audit({
        ...event,
        guildId: guild.id,
        outcome: "pending",
        delivery: "disabled",
        state: snapshot,
      });
      let result = "completed";
      let data = operation.data;
      let expiresAt: Date | null = null;
      if (roleId) {
        const assignment = await roles.assign(
          guild,
          actor,
          operation,
          roleId,
          policies,
        );
        data = { ...data, roleId };
        if (assignment) {
          data = {
            ...data,
            relatedId: assignment.id,
            assignmentStartedAt: assignment.startsAt.getTime(),
          };
          expiresAt = assignment.expiresAt;
        }
      } else if (assignmentId) {
        const assignment = await roles.change(
          guild,
          actor,
          operation,
          assignmentId,
          policies,
          language,
        );
        requireCondition(
          assignment.status === "revoked" || assignment.status === "active",
          "conflict",
        );
        data = {
          ...data,
          relatedId: assignment.id,
          roleId: assignment.roleId,
          assignmentStartedAt: assignment.startsAt.getTime(),
          previousExpiresAt: assignment.previousExpiresAt.getTime(),
        };
        expiresAt = assignment.expiresAt;
      } else {
        const moderationResult = await moderation.execute(
          guild,
          actor,
          operation,
          policies.protectedRoles,
        );
        result = moderationResult.result;
        data = moderationResult.data;
        expiresAt = moderationResult.expiresAt ?? null;
      }
      const completed = await store.completeOperation(
        guild.id,
        operation.id,
        { status: "successful", result, data, expiresAt },
        {
          ...event,
          guildId: guild.id,
          outcome: "successful",
          referenceId: data.relatedId ?? operation.id,
          state: {
            ...snapshot,
            result,
            ...(data.duration !== undefined ? { duration: data.duration } : {}),
            ...(expiresAt ? { expiresAt: expiresAt.getTime() } : {}),
            ...(operation.caseNumber
              ? { caseNumber: String(operation.caseNumber) }
              : {}),
            ...(data.roleId ? { roleId: data.roleId } : {}),
            ...(roleId
              ? {
                  heldBefore: operation.kind === "remove",
                  heldAfter: operation.kind !== "remove",
                }
              : {}),
            ...(data.previousSendMessages !== undefined
              ? {
                  beforeSendMessages: data.previousSendMessages,
                  afterSendMessages: false,
                }
              : {}),
          },
        },
      );
      await notify(guild, {
        ...completed.operation,
        completedAt: completed.operation.updatedAt,
        playerName: snapshot.targetDisplayName ?? snapshot.targetUsername,
      });
      await audit.deliver(guild, completed.audit, language).catch((error) => {
        logger.warn(
          errorDetails(error),
          "Committed operation log delivery deferred",
        );
      });
      return completed.operation;
    } catch (error) {
      const rejected = error instanceof Rejection;
      const definitive =
        rejected ||
        (error instanceof DiscordAPIError &&
          error.status >= 400 &&
          error.status < 500 &&
          error.status !== 429);
      const status = definitive ? "failed" : "uncertain";
      await store.updateOperation(guild.id, operation.id, "running", {
        status,
        result: rejected ? error.reason : "execution-error",
        expiresAt: null,
      });
      await audit(
        guild,
        { ...event, outcome: status, state: snapshot },
        language,
      );
      throw error;
    }
  }

  async function prepareOperation(
    requestId: string,
    guild: Guild,
    actor: GuildMember,
    action: string,
    targetId: string,
    reason: string,
    duration: number | null,
    amount: number | null,
    roleId?: string,
    assignmentId?: string,
  ) {
    const subject = roleId
      ? roleSubject(targetId, roleId)
      : channelActions.includes(action)
        ? "channel:" + targetId
        : action === "warn" || assignmentId
          ? null
          : "member:" + targetId;
    const confirm = confirmations.has(action);
    const operation = await store.createOperation(
      {
        guildId: guild.id,
        interactionId: requestId,
        actorId: actor.id,
        targetId,
        kind: action,
        reason,
        status: confirm ? "pending" : "running",
        subject,
        expiresAt: confirm ? new Date(Date.now() + 120_000) : null,
        data: {
          ...(duration !== null ? { duration } : {}),
          ...(amount !== null ? { amount } : {}),
        },
      },
      !roleKinds.includes(action),
    );
    requireCondition(operation, "conflict");
    return operation;
  }

  async function submitOperation(
    interaction:
      ChatInputCommandInteraction | ModalSubmitInteraction | ButtonInteraction,
    language: Language,
    guild: Guild,
    actor: GuildMember,
    action: string,
    targetId: string,
    reason: string,
    duration: number | null,
    amount: number | null,
    roleId?: string,
    assignmentId?: string,
  ) {
    const operation = await prepareOperation(
      interaction.id,
      guild,
      actor,
      action,
      targetId,
      reason,
      duration,
      amount,
      roleId,
      assignmentId,
    );
    if (confirmations.has(action)) {
      await audit(
        guild,
        {
          actorId: actor.id,
          targetId,
          reason,
          category: "moderation-logs",
          action,
          outcome: "pending",
          referenceId: operation.id,
          correlationId: interaction.id,
        },
        language,
      );
      const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
        new ButtonBuilder()
          .setCustomId("prime:confirm:" + operation.id)
          .setStyle(ButtonStyle.Danger)
          .setLabel(wording(language, "approve")),
      );
      await interaction.editReply({
        content:
          wording(language, "confirm") +
          "\n" +
          operationText(operation, language),
        components: [row],
        allowedMentions: { parse: [] },
      });
      return;
    }
    const outcome = await execute(
      guild,
      actor,
      operation,
      language,
      roleId,
      assignmentId,
    );
    await interaction.editReply({
      content:
        wording(language, "done") +
        "\n" +
        operationText(outcome, language) +
        (outcome.data.relatedId ? "\n" + outcome.data.relatedId : ""),
      allowedMentions: { parse: [] },
    });
    expireReply(() => interaction.deleteReply(), actionNoticeMs);
  }

  async function operationInput(
    guild: Guild,
    action: PanelMutation,
    input: MutationInput,
  ) {
    const { roleId, assignmentId } = input;
    const reason = input.reason.trim();
    let targetId = input.target;
    if (includesAction(assignmentActions, action)) {
      requireCondition(
        assignmentId && uuidPattern.test(assignmentId),
        "invalid",
      );
      const [assignment] = await store.temporary(guild.id, [
        eq(assignments.id, assignmentId),
      ]);
      requireCondition(assignment, "missing");
      targetId = assignment.userId;
    }
    requireCondition(
      targetId &&
        snowflakePattern.test(targetId) &&
        reason.length >= 5 &&
        reason.length <= 400 &&
        /[\p{L}\p{N}]/u.test(reason) &&
        safeUserText(reason),
      "invalid",
    );
    requireCondition(
      includesAction(assignedRoleActions, action)
        ? roleId && snowflakePattern.test(roleId)
        : roleId === undefined,
      "invalid",
    );
    requireCondition(
      includesAction(assignmentActions, action) || assignmentId === undefined,
      "invalid",
    );
    const timed = ["temp", "extend", "shorten", "timeout", "slowmode"].includes(
      action,
    );
    const raw = input.duration ?? "";
    const duration = !timed
      ? null
      : action === "slowmode" && raw === "0"
        ? 0
        : parseDuration(
            raw,
            action === "slowmode"
              ? 21600
              : action === "timeout"
                ? timeoutMaximum
                : temporaryMaximum,
            action === "slowmode" ? 1 : 60,
          );
    const amount =
      input.amount && /^\d{1,3}$/.test(input.amount)
        ? Number(input.amount)
        : null;
    requireCondition(!timed || duration !== null, "invalid");
    requireCondition(
      action !== "purge" || (amount !== null && amount >= 2 && amount <= 100),
      "invalid",
    );
    return { targetId, reason, duration, amount, roleId, assignmentId };
  }

  return {
    async webStaffPolicy(
      guild: Guild,
      actorId: string,
      roleId: string,
      capability: Capability,
      allowed: boolean,
    ) {
      const { staff } = await store.policies(guild.id);
      const actor = await authorizeStaff(guild, actorId, staff, "configure");
      const role = await selectedRole(guild, roleId);
      requireCondition(
        role.id !== guild.id &&
          !role.managed &&
          capability !== "configure" &&
          (actor.id === guild.ownerId ||
            actor.roles.highest.comparePositionTo(role) > 0),
        "denied",
      );
      await store.initialize(guild.id);
      const announcement = capability.startsWith("announcement.");
      await store.db.transaction(async (tx) => {
        await setStaffPolicy(guild.id, role.id, capability, allowed, tx);
        await tx.insert(auditEvents).values({
          guildId: guild.id,
          actorId,
          targetId: role.id,
          category: announcement ? "announcement-logs" : "command-logs",
          action: announcement
            ? "announcement.permissions"
            : "configuration.staff",
          outcome: "successful",
          state: { capability, allowed },
          correlationId: auditCorrelation.getStore(),
        });
      });
    },
    async webOperation(
      guild: Guild,
      actorId: string,
      language: Language,
      requestId: string,
      action: PanelMutation,
      input: MutationInput,
    ) {
      const { staff } = await store.policies(guild.id);
      const actor = await authorizeStaff(
        guild,
        actorId,
        staff,
        mutationCaps[action],
      );
      const { targetId, reason, duration, amount, roleId, assignmentId } =
        await operationInput(guild, action, input);
      const operation = await prepareOperation(
        "web:" + actorId + ":" + requestId,
        guild,
        actor,
        action,
        targetId,
        reason,
        duration,
        amount,
        roleId,
        assignmentId,
      );
      if (confirmations.has(action)) return operation;
      return execute(guild, actor, operation, language, roleId, assignmentId);
    },
    async webConfirm(
      guild: Guild,
      actorId: string,
      language: Language,
      id: string,
    ) {
      const pending = await store.findOperation(guild.id, id);
      requireCondition(
        pending?.actorId === actorId &&
          pending.interactionId.startsWith("web:") &&
          pending.status === "pending" &&
          pending.expiresAt &&
          pending.expiresAt.getTime() > Date.now() &&
          confirmations.has(pending.kind),
        "confirmationInvalid",
      );
      const { staff } = await store.policies(guild.id);
      const actor = await authorizeStaff(
        guild,
        actorId,
        staff,
        moderationCapability(pending.kind),
      );
      const claimed = await store.claimConfirmation(guild.id, id, actorId);
      requireCondition(claimed, "confirmationInvalid");
      return execute(guild, actor, claimed, language);
    },
    async panelOperation(
      interaction: ModalSubmitInteraction | ButtonInteraction,
      language: Language,
      action: PanelMutation,
      input: MutationInput,
    ) {
      await guard(
        interaction,
        language,
        async () => {
          const { guild, policies } = await context(interaction);
          const actor = await authorizeStaff(
            guild,
            interaction.user.id,
            policies.staff,
            mutationCaps[action],
          );
          const { targetId, reason, duration, amount, roleId, assignmentId } =
            await operationInput(guild, action, input);
          await submitOperation(
            interaction,
            language,
            guild,
            actor,
            action,
            targetId,
            reason,
            duration,
            amount,
            roleId,
            assignmentId,
          );
        },
        action,
      );
    },
    async help(interaction: ChatInputCommandInteraction, language: Language) {
      const { guild, policies } = await context(interaction);
      const actor = await member(guild, interaction.user.id);
      if (!actor) return [];
      const allows = can(actor, policies);
      return managementCommands.flatMap((definition) => {
        const name = definition.name as ManagementCommandName;
        let suffix = "";
        if (name === "role") {
          const subcommands = [
            ...(allows("roles.read") ? readRole : []),
            ...(allows("roles.write") && actor.permissions.has(P.ManageRoles)
              ? ["add", "remove"]
              : []),
            ...(allows("temporary.read") ? readTemporary : []),
            ...(allows("temporary.write") &&
            actor.permissions.has(P.ManageRoles)
              ? temporal
              : []),
          ];
          if (!subcommands.length) return [];
          suffix = " · " + subcommands.join(", ");
        } else {
          const capability =
            name === "config"
              ? "configure"
              : reads.includes(name)
                ? "moderation.read"
                : moderationCapability(name);
          const native =
            nativePermissions[name as keyof typeof nativePermissions];
          const permissions = channelActions.includes(name)
            ? interaction.memberPermissions
            : actor.permissions;
          if (!allows(capability) || (native && !permissions?.has(native)))
            return [];
        }
        return [
          {
            name: "/" + name,
            value: commandLabel(name, language) + suffix,
          },
        ];
      });
    },
    async panelAccess(guild: Guild, actorId: string) {
      const policies = await store.policies(guild.id);
      const actor = await member(guild, actorId);
      return (
        !!actor &&
        (actor.permissions.has(P.ManageGuild) ||
          capabilities.some(can(actor, policies)))
      );
    },
    async openCaseModal(interaction: ButtonInteraction, language: Language) {
      await guard(interaction, language, async () => {
        const { guild, policies } = await context(interaction);
        const actor = interaction.member;
        requireCondition(actor && interaction.memberPermissions);
        const roles =
          "cache" in actor.roles ? [...actor.roles.cache.keys()] : actor.roles;
        requireCondition(
          applicationDecision(
            guild.id,
            interaction.user.id,
            "moderation.read",
          ) ??
            permitted(
              interaction.user.id === guild.ownerId,
              interaction.memberPermissions.has(P.Administrator),
              new Set(roles),
              policies.staff,
              "moderation.read",
            ),
        );
        const input = new TextInputBuilder()
          .setCustomId("number")
          .setStyle(TextInputStyle.Short)
          .setRequired(true)
          .setMaxLength(19);
        const label = new LabelBuilder()
          .setLabel(wording(language, "caseNumber"))
          .setTextInputComponent(input);
        await interaction.showModal(
          new ModalBuilder()
            .setCustomId(caseModalId)
            .setTitle(wording(language, "caseLookup"))
            .addLabelComponents(label),
        );
      });
    },
    async panelCase(interaction: ModalSubmitInteraction, language: Language) {
      await guard(interaction, language, async () => {
        const { guild, policies } = await context(interaction);
        await authorizeStaff(
          guild,
          interaction.user.id,
          policies.staff,
          "moderation.read",
        );
        await showCase(
          interaction,
          guild,
          language,
          interaction.fields.getTextInputValue("number").trim(),
        );
      });
    },
    async panelRole(
      interaction: RoleSelectMenuInteraction,
      language: Language,
      id: string,
    ) {
      await guard(interaction, language, async () => {
        const { guild, policies } = await context(interaction);
        await authorizeStaff(
          guild,
          interaction.user.id,
          policies.staff,
          "roles.read",
        );
        await showRole(interaction, guild, id, policies);
      });
    },
    async panelStaff(interaction: ButtonInteraction, language: Language) {
      await guard(interaction, language, async () => {
        const { guild, policies } = await context(interaction);
        await authorizeStaff(
          guild,
          interaction.user.id,
          policies.staff,
          "configure",
        );
        const lines = policies.staff.map(
          (item) =>
            item.roleId +
            " · " +
            item.capability +
            " · " +
            (item.allowed ? "✓" : "×"),
        );
        await interaction.editReply({
          content:
            lines.join("\n").slice(0, 1950) || wording(language, "missing"),
          allowedMentions: { parse: [] },
        });
      });
    },
    async panelPage(
      interaction: ButtonInteraction | UserSelectMenuInteraction,
      language: Language,
      kind: PageType,
      target = "-",
    ) {
      await guard(interaction, language, () =>
        showPage(interaction, language, kind, target, 0),
      );
    },
    async button(interaction: ButtonInteraction, language: Language) {
      await guard(interaction, language, async () => {
        const [, kind, id, target, page, owner] =
          interaction.customId.split(":");
        if (kind === "page") {
          requireCondition(
            owner === interaction.user.id &&
              id &&
              [
                "roles",
                "warnings",
                "history",
                "active",
                "temporary",
                "audit",
              ].includes(id) &&
              target &&
              (target === "-" ||
                snowflakePattern.test(target) ||
                (id === "temporary" && temporaryPageFilter.test(target))) &&
              page &&
              /^\d{1,5}$/.test(page) &&
              Number(page) <= 10000,
            "confirmationInvalid",
          );
          await showPage(
            interaction,
            language,
            id as PageType,
            target,
            Number(page),
          );
          return;
        }
        requireCondition(
          kind === "confirm" && id && uuidPattern.test(id),
          "confirmationInvalid",
        );
        const { guild, policies } = await context(interaction);
        const pending = await store.findOperation(guild.id, id);
        requireCondition(
          pending?.actorId === interaction.user.id &&
            pending.status === "pending" &&
            pending.expiresAt &&
            pending.expiresAt.getTime() > Date.now() &&
            confirmations.has(pending.kind),
          "confirmationInvalid",
        );
        const actor = await authorizeStaff(
          guild,
          interaction.user.id,
          policies.staff,
          moderationCapability(pending.kind),
        );
        const claimed = await store.claimConfirmation(guild.id, id, actor.id);
        requireCondition(claimed, "confirmationInvalid");
        const outcome = await execute(guild, actor, claimed, language);
        await interaction.editReply({
          content:
            wording(language, "done") + "\n" + operationText(outcome, language),
          components: [],
          allowedMentions: { parse: [] },
        });
        expireReply(() => interaction.deleteReply(), actionNoticeMs);
      });
    },
    async command(
      interaction: ChatInputCommandInteraction,
      language: Language,
    ) {
      await guard(interaction, language, async () => {
        const { guild, policies } = await context(interaction);
        const name = interaction.commandName;
        const action =
          name === "role" ? interaction.options.getSubcommand() : name;
        const user = interaction.options.getUser("user");
        const selectedRole = interaction.options.getRole("role");
        const capability =
          name === "config"
            ? "configure"
            : name === "role"
              ? readRole.includes(action)
                ? "roles.read"
                : readTemporary.includes(action)
                  ? "temporary.read"
                  : temporal.includes(action)
                    ? "temporary.write"
                    : "roles.write"
              : reads.includes(action)
                ? "moderation.read"
                : moderationCapability(action);
        const actor = await authorizeStaff(
          guild,
          interaction.user.id,
          policies.staff,
          capability,
        );
        if (name === "config") {
          await configuration(interaction, language, guild, actor);
          return;
        }
        if (action === "info") {
          requireCondition(selectedRole, "invalid");
          await showRole(interaction, guild, selectedRole.id, policies);
          return;
        }
        if (action === "list") {
          const target = user && (await member(guild, user.id));
          requireCondition(target, "missing");
          await interaction.editReply({
            content: target.roles.cache
              .map((role) => role.name + " · " + role.id)
              .join("\n")
              .slice(0, 1950),
            allowedMentions: { parse: [] },
          });
          return;
        }
        if (action === "case") {
          await showCase(
            interaction,
            guild,
            language,
            interaction.options.getString("id", true),
          );
          return;
        }
        if (["history", "warnings", "active", "temporary"].includes(action)) {
          await showPage(
            interaction,
            language,
            name === "role" && action === "history"
              ? "roles"
              : (action as PageType),
            action === "temporary"
              ? [
                  user?.id ?? "-",
                  selectedRole?.id ?? "-",
                  interaction.options.getBoolean("include-history") ? "1" : "0",
                ].join(",")
              : (user?.id ?? "-"),
            0,
          );
          return;
        }
        requireCondition(
          roleActions.includes(action) ||
            moderationActions.some((item) => item === action),
          "invalid",
        );
        const reason = interaction.options.getString("reason", true).trim();
        requireCondition(
          reason.length >= 5 &&
            reason.length <= 400 &&
            /[\p{L}\p{N}]/u.test(reason) &&
            safeUserText(reason),
          "invalid",
        );
        const rawDuration = interaction.options.getString("duration");
        let duration: number | null = null;
        if (rawDuration !== null) {
          duration =
            action === "slowmode" && rawDuration.trim() === "0"
              ? 0
              : parseDuration(
                  rawDuration,
                  action === "slowmode"
                    ? 21600
                    : action === "timeout"
                      ? timeoutMaximum
                      : temporaryMaximum,
                  action === "slowmode" ? 1 : 60,
                );
          requireCondition(duration !== null, "invalid");
        }
        const assignmentId = ["extend", "shorten", "cancel"].includes(action)
          ? interaction.options.getString("assignment", true)
          : undefined;
        let assignmentUser: string | undefined;
        if (assignmentId) {
          requireCondition(uuidPattern.test(assignmentId), "invalid");
          const [assignment] = await store.temporary(guild.id, [
            eq(assignments.id, assignmentId),
          ]);
          requireCondition(assignment, "missing");
          assignmentUser = assignment.userId;
        }
        const targetId =
          user?.id ??
          assignmentUser ??
          (action === "unban"
            ? interaction.options.getString("user-id", true)
            : interaction.channelId);
        requireCondition(snowflakePattern.test(targetId), "invalid");
        if (["add", "remove", "temp"].includes(action))
          requireCondition(selectedRole, "invalid");
        const amount = interaction.options.getInteger("amount");
        if (action === "purge")
          requireCondition(
            amount !== null && amount >= 2 && amount <= 100,
            "invalid",
          );
        await submitOperation(
          interaction,
          language,
          guild,
          actor,
          action,
          targetId,
          reason,
          duration,
          amount,
          selectedRole?.id,
          assignmentId,
        );
      });
    },
    async reconcile(guild: Guild) {
      await roles.reconcile(guild);
      await moderation.reconcile(guild);
    },
  };
}

export type ManagementService = ReturnType<typeof createManagement>;
