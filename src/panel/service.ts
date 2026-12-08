import {
  applicationDecision,
  webAccessContext,
} from "../management/web-access-context.js";
import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  EmbedBuilder,
  LabelBuilder,
  MessageFlags,
  ModalBuilder,
  PermissionFlagsBits as P,
  StringSelectMenuBuilder,
  TextInputBuilder,
  TextInputStyle,
  type ButtonInteraction,
  type ChatInputCommandInteraction,
  type ChannelSelectMenuInteraction,
  type Guild,
  type GuildMember,
  type ModalSubmitInteraction,
  type RoleSelectMenuInteraction,
  type StringSelectMenuInteraction,
  type UserSelectMenuInteraction,
} from "discord.js";
import { and, desc, eq, inArray, isNotNull } from "drizzle-orm";
import { assignments, auditEvents, operations } from "../db/management.js";
import { gatewayLogs } from "../db/suite.js";
import type { ServiceStatus } from "../health.js";
import { isLanguage, translate, type Language } from "../localization.js";
import {
  actionNoticeMs,
  errorNoticeMs,
  expireReply,
} from "../discord/cleanup.js";
import {
  AnnouncementPanelError,
  announcementPanel,
  opensAnnouncementForm,
} from "../announcements/panel.js";
import {
  AnnouncementChangedOutside,
  announcementStorageIssue,
  createAnnouncements,
} from "../announcements/service.js";
import { announcementCopy } from "../announcements/copy.js";
import { autoPanel, copy as autoCopy } from "../automod/panel.js";
import type { AutoModeration } from "../automod/service.js";
import type { RegistrationService } from "../verification/registration.js";
import { registrationPanel } from "../verification/registration-panel.js";
import { announcementCapabilities } from "../management/policy.js";
import { t } from "../localization/suite.js";
import { ui } from "../localization/workflows.js";
import {
  displayChannel,
  displayMember,
  displayRole,
  entityDirectory,
} from "../discord/entities.js";
import { categoryLabel, deliveryLabel } from "../logging/labels.js";
import { actionLabel, type Logging } from "../logging/service.js";
import { logCategories, type LogCategory } from "../logging/events.js";
import {
  destinationChannel,
  member,
  Rejection,
  requireCondition,
  safeUserText,
  selectedMember,
  selectedRole,
  selectedTextChannel,
  uuidPattern,
} from "../management/discord.js";
import {
  capabilities,
  nativePermissions,
  targetAllowed,
  permitted,
  type Capability,
} from "../management/policy.js";
import { createAudit } from "../management/audit.js";
import type { ManagementService } from "../management/service.js";
import { pageSize, type ManagementStore } from "../management/store.js";
import { stateLabel, timestamp, wording } from "../management/text.js";
import {
  channelFields,
  entranceMessage,
  officialSite,
  roleFields,
  type Entrance,
} from "../verification/entrance.js";
import {
  createSessions,
  customId,
  panelViews,
  sessionPrefix,
  type MutationInput,
  type PanelSession,
  type PanelView,
} from "./session.js";
import {
  durationUnits,
  validateTemporaryDuration,
  assignmentActions,
  assignedRoleActions,
  channelActions,
  memberActions,
  includesAction,
  isPanelMutation,
  mutationCaps,
} from "./actions.js";
import { roleDetails } from "./role-details.js";
import {
  label,
  mutationLabel,
  panelLayout,
  type PanelDetails,
} from "./presentation.js";
import type { Logger } from "pino";
import { readFileSync } from "node:fs";

type PanelInput =
  | ButtonInteraction
  | ModalSubmitInteraction
  | StringSelectMenuInteraction
  | UserSelectMenuInteraction
  | RoleSelectMenuInteraction
  | ChannelSelectMenuInteraction;
const phaseVersion = (
  JSON.parse(
    readFileSync(new URL("../../package.json", import.meta.url), "utf8"),
  ) as { version: string }
).version;
const viewPolicies: Partial<Record<PanelView, Capability[]>> = {
  members: ["moderation.read", "moderation.member", "roles.read"],
  role: ["roles.read", "roles.write", "temporary.write"],
  temporary: ["temporary.read", "temporary.write"],
  moderate: ["moderation.read", "moderation.member", "moderation.channel"],
  staff: ["configure"],
  cases: ["moderation.read"],
  audit: ["audit.read"],
  logging: ["configure"],
  automod: ["automod.view"],
  verification: ["verification.view"],
  entrance: ["configure"],
  server: ["configure"],
  announcements: [...announcementCapabilities].filter(
    (cap) => cap !== "announcement.mentions",
  ),
};
const actionCaps: Record<string, Capability> = {
  ...mutationCaps,
  case: "moderation.read",
  copy: "configure",
  links: "configure",
  retention: "configure",
  "log-channel": "configure",
  resolution: "configure",
};

export function createManagerPanel(
  store: ManagementStore,
  management: ManagementService,
  logging: Logging,
  entrance: Entrance,
  status: () => ServiceStatus,
  setLanguage: (
    guildId: string,
    userId: string,
    language: Language,
  ) => Promise<void>,
  logger: Logger,
  autoModeration?: AutoModeration,
  registration?: RegistrationService,
) {
  const sessions = createSessions();
  const audit = createAudit(store, logger);
  const announcements = announcementPanel(createAnnouncements(store, audit));
  const automatic = autoModeration ? autoPanel(autoModeration) : undefined;
  const verification = registration
    ? registrationPanel(registration)
    : undefined;
  const studioAccess = new WeakMap<
    PanelSession,
    { language: Language; capabilities: ReadonlySet<Capability> }
  >();

  async function principal(
    interaction: PanelInput | ChatInputCommandInteraction,
    direct = false,
  ) {
    const guild = interaction.guild;
    requireCondition(guild && guild.id === interaction.guildId);
    const actor = direct
      ? interaction.member
      : await member(guild, interaction.user.id);
    requireCondition(actor);
    const state = await store.policies(guild.id);
    const permissions = direct
      ? interaction.memberPermissions
      : "permissions" in actor && typeof actor.permissions !== "string"
        ? actor.permissions
        : null;
    requireCondition(permissions && typeof permissions !== "string");
    const ids =
      "cache" in actor.roles ? [...actor.roles.cache.keys()] : actor.roles;
    const allowed = (capability: Capability) =>
      applicationDecision(guild.id, interaction.user.id, capability) ??
      permitted(
        interaction.user.id === guild.ownerId,
        permissions.has(P.Administrator),
        new Set(ids),
        state.staff,
        capability,
      );
    requireCondition(
      permissions.has(P.ManageGuild) || capabilities.some(allowed),
    );
    return { guild, actor, allowed };
  }

  function viewAllowed(
    view: PanelView,
    allowed: (capability: Capability) => boolean,
  ) {
    if (
      webAccessContext.getStore() &&
      ["entrance", "verification", "staff"].includes(view)
    )
      return false;
    const policy = viewPolicies[view];
    return !policy || policy.some(allowed);
  }

  async function build(
    guild: Guild,
    language: Language,
    session: PanelSession,
    allowed: (capability: Capability) => boolean,
    actor: GuildMember,
  ) {
    requireCondition(viewAllowed(session.view, allowed));
    const embed = new EmbedBuilder()
      .setAuthor({ name: "Prime Tank eSports" })
      .setTitle(label(language, session.view))
      .setColor(0x2458b3)
      .setFooter({ text: "Prime eSports Manager " + phaseVersion })
      .setTimestamp();
    const view = session.view;
    let more = false;
    let selectedChannel: string | undefined;
    const directory = entityDirectory(guild, true);
    const details: PanelDetails = {
      registrationAvailable: !!verification && allowed("verification.view"),
    };
    const rows = (lines: string[]) => {
      more = lines.length > pageSize;
      embed.setDescription(
        lines.slice(0, pageSize).join("\n\n").slice(0, 4000) ||
          wording(language, "missing"),
      );
    };
    if (view === "overview" || view === "status") {
      const health = status();
      embed.addFields(
        {
          name: translate(language, "gateway"),
          value: translate(
            language,
            health.gateway ? "available" : "unavailable",
          ),
          inline: true,
        },
        {
          name: translate(language, "database"),
          value: translate(
            language,
            health.database ? "available" : "unavailable",
          ),
          inline: true,
        },
        {
          name: t(language, "uptime"),
          value: timestamp(new Date(Date.now() - process.uptime() * 1000)),
          inline: true,
        },
        { name: t(language, "version"), value: phaseVersion, inline: true },
      );
      if (view === "overview") {
        embed.setDescription(
          "**" + guild.name + "**\n" + t(language, "panelHint"),
        );
        embed.addFields({
          name: t(language, "membersTotal"),
          value: String(guild.memberCount),
          inline: true,
        });
        if (health.database) {
          const [active, cases, logs, entry] = await Promise.all([
            store.db.$count(
              assignments,
              and(
                eq(assignments.guildId, guild.id),
                eq(assignments.status, "active"),
              ),
            ),
            store.db.$count(
              operations,
              and(
                eq(operations.guildId, guild.id),
                isNotNull(operations.caseNumber),
              ),
            ),
            logging.list(guild.id),
            entrance.get(guild.id),
          ]);
          embed.addFields(
            {
              name: t(language, "tempTotal"),
              value: String(active),
              inline: true,
            },
            {
              name: t(language, "caseTotal"),
              value: String(cases),
              inline: true,
            },
            {
              name: t(language, "logTotal"),
              value: String(logs.destinations.length),
              inline: true,
            },
            {
              name: t(language, "entrance"),
              value: t(
                language,
                entry.entranceChannel && entry.verifyChannel && entry.verified
                  ? "configured"
                  : "notConfigured",
              ),
              inline: true,
            },
          );
        }
      }
    } else if (
      view === "role" &&
      session.roleHistory &&
      session.target &&
      allowed("roles.read")
    ) {
      const history = await store.operationPage(
        guild.id,
        [
          eq(operations.targetId, session.target),
          inArray(operations.kind, [
            ...assignedRoleActions,
            ...assignmentActions,
          ]),
        ],
        session.page,
      );
      rows(
        await Promise.all(
          history.map(async (row) => {
            const by = await directory.member(row.actorId);
            return [
              actionLabel(language, row.kind) +
                " · " +
                stateLabel(language, row.status) +
                " · " +
                timestamp(row.createdAt),
              ui(language, "assignedBy") + " · " + displayMember(language, by),
              safeUserText(row.reason) ? row.reason : "—",
            ].join("\n");
          }),
        ),
      );
      embed.setTitle(ui(language, "roleHistory"));
    } else if (view === "temporary" && !allowed("temporary.read")) {
      embed.setDescription(wording(language, "tempHint"));
    } else if (view === "temporary") {
      const entries = await store.temporary(
        guild.id,
        [eq(assignments.status, "active")],
        session.page,
      );
      const selected = session.assignment
        ? (entries.find((row) => row.id === session.assignment) ??
          (
            await store.temporary(guild.id, [
              eq(assignments.id, session.assignment),
            ])
          )[0])
        : undefined;
      const described = await Promise.all(
        entries.slice(0, pageSize).map(async (row) => {
          const [target, role, by] = await Promise.all([
            directory.member(row.userId),
            directory.role(row.roleId),
            directory.member(row.actorId),
          ]);
          return {
            id: row.id,
            label: `${target?.displayName ?? ui(language, "unavailableUser")} · ${role?.name ?? ui(language, "unavailableRole")}`,
            value: [
              displayMember(language, target) +
                " · " +
                displayRole(language, role),
              ui(language, "assignedBy") + " · " + displayMember(language, by),
              wording(language, "reason") +
                " · " +
                (safeUserText(row.reason) ? row.reason : "—"),
              ui(language, "starts") + " · " + timestamp(row.startsAt),
              wording(language, "expires") +
                " · " +
                timestamp(row.expiresAt) +
                " · " +
                ui(language, "remaining") +
                " <t:" +
                Math.floor(row.expiresAt.getTime() / 1000) +
                ":R>",
              stateLabel(language, row.status),
            ].join("\n"),
          };
        }),
      );
      details.assignments = described;
      more = entries.length > pageSize;
      embed.setDescription(
        described
          .map((item) => item.value)
          .join("\n\n")
          .slice(0, 3500) || wording(language, "missing"),
      );
      if (session.assignment) {
        const shown = selected
          ? (described.find((item) => item.id === selected.id)?.label ??
            displayRole(language, await directory.role(selected.roleId)))
          : ui(language, "unavailable");
        embed.addFields({
          name: ui(language, "chooseAssignment"),
          value: (
            shown +
            (selected
              ? "\n" + t(language, "assignmentId") + ": " + selected.id
              : "")
          ).slice(0, 1024),
        });
      }
      if (
        !allowed("temporary.write") ||
        (selected && selected.status !== "active") ||
        (session.assignment && !selected)
      )
        details.blocked = [...assignmentActions];
    } else if (view === "cases") {
      const filters = [isNotNull(operations.caseNumber)];
      if (session.target) filters.push(eq(operations.targetId, session.target));
      const entries = await store.operationPage(
        guild.id,
        filters,
        session.page,
      );
      rows(
        await Promise.all(
          entries.map(
            async (row) =>
              "#" +
              row.caseNumber +
              " · " +
              actionLabel(language, row.kind) +
              " · " +
              stateLabel(language, row.status) +
              "\n" +
              displayMember(language, await directory.member(row.targetId)) +
              " · " +
              timestamp(row.createdAt),
          ),
        ),
      );
    } else if (view === "audit") {
      const [active, passive] = await Promise.all([
        store.db
          .select()
          .from(auditEvents)
          .where(eq(auditEvents.guildId, guild.id))
          .orderBy(desc(auditEvents.createdAt))
          .limit(pageSize + 1)
          .offset(session.page * pageSize),
        store.db
          .select()
          .from(gatewayLogs)
          .where(eq(gatewayLogs.guildId, guild.id))
          .orderBy(desc(gatewayLogs.createdAt))
          .limit(pageSize + 1)
          .offset(session.page * pageSize),
      ]);
      more = active.length > pageSize || passive.length > pageSize;
      const passiveActors = new Map(
        await Promise.all(
          passive
            .slice(0, pageSize)
            .filter((row) => row.actorId)
            .map(
              async (row) =>
                [row.actorId!, await directory.member(row.actorId!)] as const,
            ),
        ),
      );
      embed.addFields(
        {
          name: wording(language, "audit"),
          value:
            active
              .slice(0, pageSize)
              .map(
                (row) =>
                  actionLabel(language, row.action) +
                  " · " +
                  stateLabel(language, row.outcome) +
                  " · " +
                  deliveryLabel(language, row.delivery) +
                  " · " +
                  timestamp(row.createdAt),
              )
              .join("\n")
              .slice(0, 1024) || wording(language, "missing"),
        },
        {
          name: t(language, "logging"),
          value:
            passive
              .slice(0, pageSize)
              .map(
                (row) =>
                  actionLabel(language, row.action) +
                  " · " +
                  (row.actorId
                    ? displayMember(
                        language,
                        passiveActors.get(row.actorId) ?? null,
                      )
                    : t(language, "auditUnknown")) +
                  " · " +
                  deliveryLabel(language, row.delivery) +
                  " · " +
                  timestamp(row.createdAt),
              )
              .join("\n")
              .slice(0, 1024) || wording(language, "missing"),
        },
      );
    } else if (view === "logging") {
      const { policies, destinations } = await logging.list(guild.id);
      selectedChannel = destinations.find(
        (item) => item.category === session.category,
      )?.channelId;
      for (const category of logCategories) {
        const policy = policies.find((row) => row.category === category);
        const destination = destinations.find(
          (row) => row.category === category,
        );
        embed.addFields({
          name: categoryLabel(language, category),
          value:
            ui(language, "passive") +
            " · " +
            t(language, policy?.enabled ? "enabled" : "disabled") +
            " · " +
            (destination ? "<#" + destination.channelId + ">" : "—") +
            " · " +
            ui(language, "retention") +
            " " +
            (policy?.retentionDays ?? 30),
          inline: true,
        });
      }
    } else if (view === "entrance") {
      const config = await entrance.get(guild.id);
      const field = channelFields.find((item) => item === session.setting);
      if (field) selectedChannel = config[field];
      const configuredRole = roleFields.find(
        (item) => item === session.setting,
      );
      if (configuredRole)
        details.role =
          (await directory.role(config[configuredRole]))?.id ?? null;
      const bindings = await entrance.bindings(guild.id);
      for (const field of channelFields)
        embed.addFields({
          name: t(language, field),
          value: config[field]
            ? displayChannel(language, await directory.channel(config[field]))
            : "—",
          inline: true,
        });
      for (const field of roleFields)
        embed.addFields({
          name: t(language, field),
          value: config[field]
            ? displayRole(language, await directory.role(config[field]))
            : "—",
          inline: true,
        });
      embed.addFields(
        {
          name: t(language, "official"),
          value: config.official ?? officialSite,
        },
        {
          name: t(language, "publicAz"),
          value: t(language, config.publicAz ? "enabled" : "disabled"),
          inline: true,
        },
      );
      if (bindings.some((row) => row.state !== "ready"))
        embed.setDescription(t(language, "reconciliation"));
      else embed.setDescription(t(language, "pending"));
    } else if (view === "server") {
      embed.addFields(
        { name: t(language, "server"), value: guild.name, inline: true },
        {
          name: t(language, "membersTotal"),
          value: String(guild.memberCount),
          inline: true,
        },
      );
      const [pending, temporary] = await Promise.all([
        store.operationPage(
          guild.id,
          [eq(operations.status, "uncertain")],
          session.page,
        ),
        store.temporary(
          guild.id,
          [eq(assignments.status, "uncertain")],
          session.page,
        ),
      ]);
      more = pending.length > pageSize || temporary.length > pageSize;
      embed.setDescription(
        pending
          .slice(0, pageSize)
          .map((row) => row.id + " · " + row.kind + " · " + row.targetId)
          .concat(
            temporary
              .slice(0, pageSize)
              .map(
                (row) =>
                  row.id +
                  " · " +
                  wording(language, "temporary") +
                  " · " +
                  row.userId,
              ),
          )
          .join("\n")
          .slice(0, 3900) || wording(language, "missing"),
      );
      embed.addFields({
        name: t(language, "test"),
        value: t(language, entrance.testMode ? "enabled" : "disabled"),
      });
    } else if (view === "staff") {
      const policies = (await store.policies(guild.id)).staff;
      rows(
        await Promise.all(
          policies
            .slice(session.page * pageSize, (session.page + 1) * pageSize + 1)
            .map(
              async (row) =>
                displayRole(language, await directory.role(row.roleId)) +
                " · " +
                row.capability +
                " · " +
                (row.allowed ? "✓" : "×"),
            ),
        ),
      );
    } else if (view === "language") {
      embed.setDescription(translate(language, "languageCurrent"));
    } else {
      embed.setDescription(
        wording(
          language,
          view === "role"
            ? "roleHint"
            : view === "moderate"
              ? "modHint"
              : "historyHint",
        ),
      );
      if (view === "members" && session.target && allowed("roles.read")) {
        const target = await directory.member(session.target);
        if (target)
          embed.addFields({
            name: ui(language, "memberRoles"),
            value:
              target.roles.cache
                .filter((role) => role.id !== guild.id)
                .map((role) => displayRole(language, role))
                .join("\n")
                .slice(0, 1024) || wording(language, "missing"),
          });
      }
    }
    const memberView = [
      "members",
      "role",
      "temporary",
      "moderate",
      "cases",
    ].includes(view);
    const pairView = view === "role" || view === "temporary";
    const [target, role] = await Promise.all([
      memberView ? directory.member(session.target) : null,
      pairView ? directory.role(session.role) : null,
    ]);
    if (memberView && session.target) {
      details.member = target?.id ?? null;
      embed.addFields({
        name: wording(language, "target"),
        value: target
          ? displayMember(language, target)
          : ui(language, "unavailable"),
      });
      if (target?.displayAvatarURL)
        embed.setThumbnail(target.displayAvatarURL());
    }
    if (pairView) {
      if (session.role) {
        details.role = role?.id ?? null;
        embed.addFields({
          name: wording(language, "role"),
          value: role
            ? displayRole(language, role)
            : ui(language, "unavailable"),
        });
      }
      const bot =
        target && role ? await directory.member(guild.client?.user?.id) : null;
      const preview = await roleDetails(
        store,
        language,
        actor,
        target,
        role,
        bot,
        allowed,
      );
      details.blocked = [
        ...(details.blocked ?? []),
        ...preview.blocked,
        ...(!allowed("temporary.write") ? assignmentActions : []),
      ];
      embed.addFields({
        name: ui(language, "policy"),
        value: preview.explanation.join("\n"),
      });
    }
    if (view === "moderate") {
      selectedChannel = session.moderationChannel;
      if (target) {
        const until = target.communicationDisabledUntilTimestamp ?? 0;
        embed.addFields({
          name: wording(language, "status"),
          value:
            until > Date.now()
              ? ui(language, "timeoutActive") + " " + timestamp(new Date(until))
              : ui(language, "noTimeout"),
        });
      }
      details.blocked = [
        ...(!allowed("moderation.member")
          ? [...memberActions, "unban"]
          : !target
            ? memberActions
            : []),
        ...(!allowed("moderation.channel") ? channelActions : []),
      ];
      if (guild.client?.user) {
        const bot = await directory.member(guild.client.user.id);
        if (
          target &&
          allowed("moderation.member") &&
          (!bot ||
            !targetAllowed(
              actor,
              bot,
              target,
              (await store.policies(guild.id)).protectedRoles,
            ))
        )
          details.blocked.push(...memberActions);
        for (const action of [...memberActions, "unban"] as const)
          if (
            !actor.permissions.has(nativePermissions[action]) ||
            (action !== "warn" &&
              !bot?.permissions.has(nativePermissions[action]))
          )
            details.blocked.push(action);
        if (selectedChannel) {
          const channel = await directory.channel(selectedChannel);
          for (const action of channelActions) {
            const permission = nativePermissions[action];
            if (
              !channel?.isTextBased() ||
              !bot ||
              !channel.permissionsFor(bot).has([P.ViewChannel, permission]) ||
              !channel.permissionsFor(actor).has([P.ViewChannel, permission])
            )
              details.blocked.push(action);
          }
        }
      }
      if (details.blocked.length)
        embed.setDescription(ui(language, "moderationDenied"));
    }
    if (selectedChannel) {
      const channel = await directory.channel(selectedChannel);
      const visible = channel?.permissionsFor(actor).has(P.ViewChannel)
        ? channel
        : null;
      embed.addFields({
        name: ui(language, "destination"),
        value: visible
          ? displayChannel(language, visible)
          : ui(language, "unavailable"),
      });
      selectedChannel = visible?.id;
    }
    const layout = panelLayout(
      language,
      session,
      embed,
      more,
      entrance.testMode,
      allowed("configure"),
      selectedChannel,
      details,
    );
    if (view === "automod") {
      requireCondition(automatic, "missing");
      const view = await automatic.render(actor, session, language, allowed);
      embed
        .setTitle(autoCopy(language, "title") + " · " + view.title)
        .setDescription(view.description);
      layout.components.push(...view.components);
    }
    if (view === "verification") {
      requireCondition(verification, "missing");
      const page = await verification.render(guild, session, language, allowed);
      embed.setTitle(page.title).setDescription(page.description);
      layout.components.push(...page.components);
    }
    if (view !== "announcements") return layout;
    const studio = await announcements.render(
      guild,
      session,
      language,
      allowed,
      layout,
    );
    studioAccess.set(session, {
      language,
      capabilities: new Set(capabilities.filter(allowed)),
    });
    return studio;
  }

  function modal(
    session: PanelSession,
    kind: string,
    language: Language,
    config?: Awaited<ReturnType<Entrance["get"]>>,
    target?: string,
  ) {
    const token = sessions.draft(
      session,
      kind,
      kind === "retention" || kind === "log-channel"
        ? session.category
        : (target ?? session.target),
      session.role,
    );
    const builder = new ModalBuilder().setCustomId(
      customId(
        session,
        kind === "log-channel" ? "submit-logging" : "submit",
        token,
      ),
    );
    const field = (
      id: string,
      title: string,
      max: number,
      required = true,
      value?: string,
      paragraph = false,
      description?: string,
    ) => {
      const input = new TextInputBuilder()
        .setCustomId(id)
        .setStyle(paragraph ? TextInputStyle.Paragraph : TextInputStyle.Short)
        .setMaxLength(max)
        .setRequired(required);
      if (value) input.setValue(value);
      const label = new LabelBuilder()
        .setLabel(title.slice(0, 45))
        .setTextInputComponent(input);
      if (description) label.setDescription(description);
      builder.addLabelComponents(label);
    };
    if (kind === "copy") {
      builder.setTitle(t(language, "editCopy"));
      field(
        "welcome",
        t(language, "welcome"),
        280,
        false,
        config?.copy?.[language]?.welcome,
        true,
      );
      field(
        "rules",
        t(language, "rules"),
        280,
        false,
        config?.copy?.[language]?.rules,
        true,
      );
      field(
        "instructions",
        t(language, "instructions"),
        400,
        false,
        config?.copy?.[language]?.instructions,
        true,
      );
    } else if (kind === "links") {
      builder.setTitle(t(language, "editLinks"));
      field(
        "website",
        t(language, "official"),
        160,
        false,
        config?.official ?? officialSite,
      );
      field("banner", t(language, "artwork"), 400, false, config?.artwork);
    } else if (kind === "case") {
      builder.setTitle(wording(language, "caseLookup"));
      field("number", wording(language, "caseNumber"), 19);
    } else if (kind === "log-channel") {
      builder.setTitle(t(language, "channelId"));
      field("channel", t(language, "channelId"), 20);
    } else if (kind === "retention") {
      builder.setTitle(t(language, "retention"));
      field("days", t(language, "retention"), 2);
    } else if (kind === "resolution") {
      builder.setTitle(t(language, "review"));
      field("id", wording(language, "caseNumber"), 36);
      field("reason", wording(language, "reason"), 400, true, undefined, true);
    } else {
      builder.setTitle(mutationLabel(language, kind));
      field("reason", wording(language, "reason"), 400, true, undefined, true);
      if (kind === "temp" || kind === "extend" || kind === "shorten") {
        field(
          "duration",
          ui(language, "amountDuration"),
          7,
          true,
          undefined,
          false,
          ui(language, "durationHelp"),
        );
        builder.addLabelComponents(
          new LabelBuilder()
            .setLabel(ui(language, "unit"))
            .setStringSelectMenuComponent(
              new StringSelectMenuBuilder().setCustomId("unit").addOptions(
                Object.entries(durationUnits).map(([value, name]) => ({
                  label: ui(language, name),
                  value,
                  default: value === "m",
                })),
              ),
            ),
        );
      } else if (kind === "timeout" || kind === "slowmode")
        field("duration", t(language, "durationInput"), 32);
      if (includesAction(assignmentActions, kind))
        field(
          "assignment",
          t(language, "assignmentId"),
          36,
          true,
          session.assignment,
        );
      if (kind === "unban") field("user", wording(language, "target"), 20);
      if (kind === "purge") field("amount", t(language, "amount"), 3);
    }
    return builder;
  }

  async function resolveUncertain(
    guild: Guild,
    actor: GuildMember,
    id: string,
    reason: string,
    language: Language,
    correlationId: string,
  ) {
    requireCondition(actor.id === guild.ownerId);
    requireCondition(
      uuidPattern.test(id) && reason.length >= 5 && safeUserText(reason),
      "invalid",
    );
    const operation = await store.findOperation(guild.id, id);
    if (operation) {
      requireCondition(operation.status === "uncertain", "conflict");
      // Lock/unlock needs immutable overwrite evidence before another write can safely proceed.
      requireCondition(
        operation.kind !== "lock" && operation.kind !== "unlock",
        "conflict",
      );
      const completed = await store.db.transaction(async (tx) => {
        const [row] = await tx
          .update(operations)
          .set({
            status: "reviewed",
            result: "manually-reviewed",
            updatedAt: new Date(),
          })
          .where(
            and(
              eq(operations.guildId, guild.id),
              eq(operations.id, id),
              eq(operations.status, "uncertain"),
            ),
          )
          .returning();
        requireCondition(row, "conflict");
        const [event] = await tx
          .insert(auditEvents)
          .values({
            guildId: guild.id,
            actorId: actor.id,
            targetId: row.targetId,
            reason,
            outcome: "successful",
            action: "manualResolution",
            category: "system-logs",
            referenceId: id,
            correlationId,
          })
          .returning();
        return event;
      });
      if (completed) await audit.deliver(guild, completed, language);
    } else {
      const [assignment] = await store.temporary(guild.id, [
        eq(assignments.id, id),
      ]);
      requireCondition(assignment?.status === "uncertain", "conflict");
      const target = await member(guild, assignment.userId);
      requireCondition(!target?.roles.cache.has(assignment.roleId), "conflict");
      const event = await store.db.transaction(async (tx) => {
        const [row] = await tx
          .update(assignments)
          .set({
            status: "reviewed",
            result: "manually-reviewed-role-absent",
            updatedAt: new Date(),
          })
          .where(
            and(
              eq(assignments.guildId, guild.id),
              eq(assignments.id, id),
              eq(assignments.status, "uncertain"),
            ),
          )
          .returning();
        requireCondition(row, "conflict");
        const [entry] = await tx
          .insert(auditEvents)
          .values({
            guildId: guild.id,
            actorId: actor.id,
            targetId: assignment.userId,
            action: "manualResolution",
            reason,
            outcome: "successful",
            category: "system-logs",
            referenceId: id,
            correlationId,
          })
          .returning();
        return entry;
      });
      if (event) await audit.deliver(guild, event, language);
    }
  }

  async function notice(
    interaction: PanelInput | ChatInputCommandInteraction,
    content: string,
  ) {
    const updatesPanel =
      interaction.isMessageComponent() ||
      (interaction.isModalSubmit() &&
        /^(submit-logging$|ann-submit-)/.test(
          interaction.customId.split(":")[2] ?? "",
        ) &&
        interaction.isFromMessage());
    if (updatesPanel && interaction.deferred) {
      const message = await interaction.followUp({
        content,
        flags: MessageFlags.Ephemeral,
      });
      if (message)
        expireReply(
          () => interaction.webhook.deleteMessage(message.id),
          errorNoticeMs,
        );
    } else {
      if (interaction.deferred || interaction.replied)
        await interaction.editReply({ content });
      else await interaction.reply({ content, flags: MessageFlags.Ephemeral });
      expireReply(() => interaction.deleteReply(), errorNoticeMs);
    }
  }

  return {
    async open(interaction: ChatInputCommandInteraction, language: Language) {
      try {
        const { guild, actor, allowed } = await principal(interaction);
        const session = sessions.open(guild.id, interaction.user.id);
        if (interaction.channelId)
          session.moderationChannel = interaction.channelId;
        await interaction.editReply(
          await build(guild, language, session, allowed, actor as GuildMember),
        );
      } catch (error) {
        if (!(error instanceof Rejection)) throw error;
        await notice(interaction, wording(language, error.reason));
      }
    },
    async interact(interaction: PanelInput, language: Language) {
      const [, sessionId, routeAction, token] = interaction.customId.split(":");
      const navigation =
        routeAction === "navigate" &&
        interaction.isStringSelectMenu() &&
        interaction.values.length === 1
          ? interaction.values[0]
          : undefined;
      const action =
        navigation &&
        [
          "nav-home",
          "nav-back",
          "nav-refresh",
          "nav-close",
          "nav-next",
          "nav-previous",
        ].includes(navigation)
          ? navigation.slice(4)
          : routeAction;
      const session =
        sessionId &&
        sessions.get(sessionId, interaction.guildId, interaction.user.id);
      if (session && session.view === "announcements") {
        language = studioAccess.get(session)?.language ?? language;
        if (session.busy) {
          await notice(interaction, announcementCopy(language, "busy"));
          return;
        }
      }
      if (
        !session ||
        !action ||
        session.busy ||
        (!["submit", "submit-logging", "confirm", "confirm-role"].includes(
          action,
        ) &&
          !action.startsWith("auto-submit-") &&
          token !== String(session.revision))
      ) {
        await notice(interaction, t(language, "expired"));
        return;
      }
      session.busy = true;
      try {
        if (interaction.isButton() && opensAnnouncementForm(action)) {
          const access = studioAccess.get(session);
          requireCondition(
            interaction.guild && session.view === "announcements" && access,
          );
          language = access.language;
          // Opening the owner's private form only reads the in-memory draft.
          // Modal submissions are independently authorized using current policies.
          await announcements.handle(
            interaction,
            interaction.guild,
            session,
            language,
            (capability) => access.capabilities.has(capability),
            action,
            token,
          );
          return;
        }
        const direct =
          (interaction.isButton() && action.startsWith("form-")) ||
          (interaction.isStringSelectMenu() && action === "choose-form");
        const { guild, actor, allowed } = await principal(interaction, direct);
        requireCondition(viewAllowed(session.view, allowed));
        if (action.startsWith("verify-")) {
          requireCondition(
            verification &&
              session.view === "verification" &&
              (interaction.isButton() ||
                interaction.isModalSubmit() ||
                interaction.isStringSelectMenu() ||
                interaction.isUserSelectMenu()),
          );
          const outcome = await verification.handle(
            interaction,
            guild,
            session,
            language,
            action,
          );
          if (outcome === "modal") return;
          session.revision++;
          await interaction.editReply(
            await build(
              guild,
              language,
              session,
              allowed,
              actor as GuildMember,
            ),
          );
          return;
        }
        if (action.startsWith("auto-")) {
          requireCondition(
            automatic &&
              session.view === "automod" &&
              (interaction.isButton() ||
                interaction.isModalSubmit() ||
                interaction.isStringSelectMenu()),
          );
          if (!interaction.isModalSubmit())
            requireCondition(Number(token) === session.revision, "conflict");
          const outcome = await automatic.handle(
            interaction,
            actor as GuildMember,
            session,
            language,
            action,
          );
          if (outcome === "modal") return;
          session.revision++;
          await interaction.editReply(
            await build(
              guild,
              language,
              session,
              allowed,
              actor as GuildMember,
            ),
          );
          return;
        }
        if (action.startsWith("ann-")) {
          requireCondition(
            session.view === "announcements" &&
              (interaction.isButton() ||
                interaction.isModalSubmit() ||
                interaction.isStringSelectMenu() ||
                interaction.isRoleSelectMenu() ||
                interaction.isChannelSelectMenu()),
          );
          const outcome = await announcements.handle(
            interaction,
            guild,
            session,
            language,
            allowed,
            action,
            token,
          );
          if (outcome === "modal") return;
          const previousRevision = session.revision++;
          try {
            const payload = Object.assign(
              { content: null },
              await build(
                guild,
                language,
                session,
                allowed,
                actor as GuildMember,
              ),
            );
            if (interaction.deferred || interaction.replied)
              await interaction.editReply(payload);
            else if (
              !interaction.isModalSubmit() ||
              interaction.isFromMessage()
            )
              await interaction.update(payload);
            else
              await interaction.reply({
                ...payload,
                content: payload.content ?? "",
                flags: MessageFlags.Ephemeral,
              });
          } catch (error) {
            // A failed update leaves the old controls visible. Keep their revision
            // usable without undoing a completed database or Discord mutation.
            session.revision = previousRevision;
            throw error;
          }
          if (outcome === "success") {
            const message = await interaction.followUp({
              content: announcementCopy(language, "done"),
              flags: MessageFlags.Ephemeral,
            });
            if (message)
              expireReply(
                () => interaction.webhook.deleteMessage(message.id),
                actionNoticeMs,
              );
          }
          return;
        }
        if (direct) {
          const kind = interaction.isStringSelectMenu()
            ? interaction.values[0]
            : action.slice(5);
          requireCondition(kind, "invalid");
          if (action === "choose-form")
            requireCondition(
              session.view === "temporary"
                ? includesAction(assignmentActions, kind)
                : session.view === "moderate" &&
                    (includesAction(channelActions, kind) ||
                      includesAction(memberActions, kind) ||
                      kind === "unban"),
              "invalid",
            );
          const capability = actionCaps[kind];
          requireCondition(capability && allowed(capability));
          if (
            includesAction(memberActions, kind) ||
            includesAction(assignedRoleActions, kind)
          )
            requireCondition(
              session.target &&
                (!["add", "remove", "temp"].includes(kind) || session.role),
              "invalid",
            );
          if (kind === "retention" || kind === "log-channel")
            requireCondition(session.category, "invalid");
          const config =
            kind === "copy" || kind === "links"
              ? await entrance.get(guild.id)
              : undefined;
          if (isPanelMutation(kind)) session.operation = kind;
          await interaction.showModal(
            modal(
              session,
              kind,
              language,
              config,
              includesAction(channelActions, kind)
                ? (session.moderationChannel ?? interaction.channelId)
                : undefined,
            ),
          );
          return;
        }
        requireCondition("roles" in actor && "cache" in actor.roles);
        const staff = actor as GuildMember;
        if (interaction.isModalSubmit()) {
          const draft = token && sessions.consume(session, token);
          const capability = draft ? actionCaps[draft.kind] : undefined;
          requireCondition(
            ["submit", "submit-logging"].includes(action) &&
              draft &&
              capability &&
              allowed(capability),
            "confirmationInvalid",
          );
          const value = (id: string) =>
            interaction.fields.getTextInputValue(id).trim();
          if (isPanelMutation(draft.kind)) {
            const target =
              draft.kind === "unban" ? value("user") : draft.target;
            const withUnit = ["temp", "extend", "shorten"].includes(draft.kind);
            let duration: string | undefined;
            if (withUnit) {
              const unit =
                interaction.fields.fields?.has("unit") === false
                  ? undefined
                  : interaction.fields.getStringSelectValues("unit")?.[0];
              const result = validateTemporaryDuration(
                value("duration"),
                unit ?? "",
              );
              if ("error" in result) {
                await notice(interaction, ui(language, result.error));
                return;
              }
              duration = result.value;
            }
            const input: MutationInput = {
              reason: value("reason"),
              ...(target ? { target } : {}),
              ...(draft.role && includesAction(assignedRoleActions, draft.kind)
                ? { roleId: draft.role }
                : {}),
              ...(["timeout", "temp", "slowmode", "extend", "shorten"].includes(
                draft.kind,
              )
                ? { duration: duration ?? value("duration") }
                : {}),
              ...(includesAction(assignmentActions, draft.kind)
                ? { assignmentId: value("assignment") }
                : {}),
              ...(draft.kind === "purge" ? { amount: value("amount") } : {}),
            };
            if (
              includesAction(assignedRoleActions, draft.kind) ||
              includesAction(assignmentActions, draft.kind)
            ) {
              if (draft.revision !== session.revision) {
                await notice(interaction, ui(language, "roleDefer"));
                return;
              }
              requireCondition(
                input.reason.length >= 5 &&
                  input.reason.length <= 400 &&
                  safeUserText(input.reason),
                "invalid",
              );
              const assignment =
                input.assignmentId && uuidPattern.test(input.assignmentId)
                  ? (
                      await store.temporary(guild.id, [
                        eq(assignments.id, input.assignmentId),
                      ])
                    )[0]
                  : undefined;
              requireCondition(
                !input.assignmentId || assignment?.status === "active",
                "invalid",
              );
              const directory = entityDirectory(guild, true);
              const [target, role] = await Promise.all([
                directory.member(input.target ?? assignment?.userId),
                directory.role(input.roleId ?? assignment?.roleId),
              ]);
              requireCondition(
                (target && role) || (assignment && draft.kind === "cancel"),
                "invalid",
              );
              const key = sessions.draft(
                session,
                "review-" + draft.kind,
                undefined,
                undefined,
                { action: draft.kind, input },
              );
              const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
                new ButtonBuilder()
                  .setCustomId(customId(session, "confirm-role", key))
                  .setStyle(
                    draft.kind === "remove" || draft.kind === "cancel"
                      ? ButtonStyle.Danger
                      : ButtonStyle.Primary,
                  )
                  .setLabel(wording(language, "approve")),
              );
              await interaction.editReply({
                content: [
                  mutationLabel(language, draft.kind),
                  wording(language, "confirm"),
                  displayMember(language, target),
                  displayRole(language, role),
                  ...(input.duration
                    ? [ui(language, "amountDuration") + ": " + input.duration]
                    : []),
                  wording(language, "reason") + ": " + input.reason,
                ].join("\n"),
                components: [row],
                allowedMentions: { parse: [] },
              });
            } else
              await management.panelOperation(
                interaction,
                language,
                draft.kind,
                input,
              );
            return;
          }
          if (draft.kind === "case") {
            await management.panelCase(interaction, language);
            return;
          }
          if (draft.kind === "copy")
            await entrance.setText(guild, staff, language, {
              welcome: value("welcome"),
              rules: value("rules"),
              instructions: value("instructions"),
            });
          if (draft.kind === "links")
            await entrance.setLinks(
              guild,
              staff,
              value("website"),
              value("banner"),
            );
          if (draft.kind === "log-channel") {
            const category = logCategories.find(
              (item) => item === draft.target,
            );
            requireCondition(
              category &&
                session.view === "logging" &&
                session.category === category &&
                draft.revision === session.revision,
              "invalid",
            );
            const channel = await logging.setChannel(
              guild,
              staff,
              category,
              value("channel"),
            );
            session.revision++;
            const panel = await build(guild, language, session, allowed, staff);
            await interaction.editReply({
              ...panel,
              content: `${t(language, "logChannelSaved")} · ${categoryLabel(language, category)} · ${displayChannel(language, channel)}`,
              allowedMentions: { parse: [] },
            });
            return;
          }
          if (draft.kind === "retention") {
            requireCondition(
              draft.target && (await logging.policy(guild.id, draft.target)),
              "invalid",
            );
            const days = value("days");
            requireCondition(
              draft.target &&
                /^\d{1,2}$/.test(days) &&
                Number(days) >= 1 &&
                Number(days) <= 90 &&
                logCategories.some((category) => category === draft.target),
              "invalid",
            );
            await logging.configure(guild.id, draft.target as LogCategory, {
              retentionDays: Number(days),
            });
          }
          if (draft.kind === "resolution") {
            await resolveUncertain(
              guild,
              staff,
              value("id"),
              value("reason"),
              language,
              interaction.id,
            );
            await notice(interaction, t(language, "noReplay"));
          } else await notice(interaction, t(language, "saved"));
          return;
        }
        if (action === "confirm-role" && interaction.isButton()) {
          const draft = token && sessions.consume(session, token);
          requireCondition(
            draft &&
              draft.review &&
              draft.revision === session.revision &&
              allowed(mutationCaps[draft.review.action]),
            "confirmationInvalid",
          );
          await management.panelOperation(
            interaction,
            language,
            draft.review.action,
            draft.review.input,
          );
          return;
        }
        if (
          (action === "member-roles" || action === "role-info") &&
          interaction.isButton()
        ) {
          requireCondition(session.view === "role" && allowed("roles.read"));
          const directory = entityDirectory(guild, true);
          if (action === "member-roles") {
            const target = await directory.member(session.target);
            if (!target) {
              await notice(interaction, ui(language, "unavailable"));
              return;
            }
            const list = target.roles.cache
              .filter((role) => role.id !== guild.id)
              .map((role) => displayRole(language, role))
              .join("\n")
              .slice(0, 1500);
            await notice(
              interaction,
              displayMember(language, target) +
                "\n" +
                (list || wording(language, "missing")),
            );
          } else {
            const role = await directory.role(session.role);
            if (!role) {
              await notice(interaction, ui(language, "unavailable"));
              return;
            }
            const preview = await roleDetails(
              store,
              language,
              staff,
              null,
              role,
              null,
              allowed,
            );
            await notice(
              interaction,
              displayRole(language, role) +
                "\n" +
                preview.explanation.join("\n"),
            );
          }
          return;
        }
        if (action === "close") {
          sessions.close(session);
          await interaction.editReply({
            content: t(language, "closed"),
            embeds: [],
            components: [],
          });
          return;
        }
        const selected =
          interaction.isAnySelectMenu() && interaction.values.length === 1
            ? interaction.values[0]
            : undefined;
        let feedback: string | undefined;
        if (action === "navigate" || action === "home" || action === "back") {
          const destination =
            action === "home"
              ? "overview"
              : action === "back"
                ? session.previous
                : panelViews.find((view) => view === selected);
          requireCondition(destination && viewAllowed(destination, allowed));
          session.previous = session.view;
          session.view = destination;
          session.page = 0;
          if (destination !== "role") delete session.roleHistory;
        } else if (action === "next" || action === "previous") {
          session.page = Math.max(
            0,
            Math.min(10000, session.page + (action === "next" ? 1 : -1)),
          );
        } else if (action === "role-history" && interaction.isButton()) {
          requireCondition(
            session.view === "role" && session.target && allowed("roles.read"),
          );
          session.roleHistory = !session.roleHistory;
          session.page = 0;
        } else if (
          action === "assignment" &&
          interaction.isStringSelectMenu()
        ) {
          requireCondition(
            session.view === "temporary" && allowed("temporary.read"),
          );
          requireCondition(
            selected &&
              uuidPattern.test(selected) &&
              (
                await store.temporary(guild.id, [eq(assignments.id, selected)])
              )[0],
            "invalid",
          );
          session.assignment = selected;
        } else if (action === "member" && interaction.isUserSelectMenu()) {
          requireCondition(
            selected &&
              memberAllowedSection(session.view) &&
              (await selectedMember(guild, selected)),
            "invalid",
          );
          session.target = selected;
          session.page = 0;
        } else if (
          action === "role" &&
          interaction.isRoleSelectMenu() &&
          (session.view === "role" || session.view === "temporary")
        ) {
          requireCondition(selected, "invalid");
          session.role = (await selectedRole(guild, selected)).id;
        } else if (
          action === "language" &&
          interaction.isStringSelectMenu() &&
          session.view === "language"
        ) {
          requireCondition(isLanguage(selected), "invalid");
          await setLanguage(guild.id, interaction.user.id, selected);
          language = selected;
        } else if (
          action === "channel" &&
          interaction.isChannelSelectMenu() &&
          session.view === "moderate"
        ) {
          requireCondition(allowed("moderation.channel"));
          requireCondition(selected, "invalid");
          session.moderationChannel = (
            await selectedTextChannel(guild, staff, selected)
          ).id;
        } else if (action !== "refresh") {
          requireCondition(allowed("configure"));
          if (action === "category" && session.view === "logging") {
            requireCondition(
              logCategories.some((category) => category === selected) &&
                selected,
              "invalid",
            );
            session.category = selected;
          } else if (action === "setting" && session.view === "entrance") {
            requireCondition(
              selected &&
                [...channelFields, ...roleFields].some(
                  (field) => field === selected,
                ),
              "invalid",
            );
            session.setting = selected;
          } else if (
            action === "test-log" &&
            session.view === "logging" &&
            session.category &&
            interaction.isButton()
          ) {
            const id = await store.destination(guild.id, session.category);
            requireCondition(id, "channelUnavailable");
            const destination = await destinationChannel(guild, staff, id);
            const event = await audit(
              guild,
              {
                actorId: staff.id,
                targetId: destination.id,
                category: session.category,
                action: "configuration.test",
                outcome: "successful",
                correlationId: interaction.id,
              },
              language,
            );
            const [delivery] = await store.db
              .select({ state: auditEvents.delivery })
              .from(auditEvents)
              .where(
                and(
                  eq(auditEvents.guildId, guild.id),
                  eq(auditEvents.id, event.id),
                ),
              );
            feedback =
              ui(
                language,
                delivery?.state === "sent" ? "testSent" : "testPending",
              ) +
              " · " +
              displayChannel(language, destination);
          } else if (
            action === "channel" &&
            interaction.isChannelSelectMenu() &&
            selected
          ) {
            const chosen = channelFields.find(
              (field) => field === session.setting,
            );
            if (session.view === "logging" && session.category) {
              const category = session.category as LogCategory;
              const channel = await logging.setChannel(
                guild,
                staff,
                category,
                selected,
              );
              feedback = `${t(language, "logChannelSaved")} · ${categoryLabel(language, category)} · ${displayChannel(language, channel)}`;
            } else if (session.view === "entrance" && chosen)
              await entrance.setChannel(guild, staff, chosen, selected);
            else throw new Rejection("invalid");
          } else if (
            action === "role" &&
            interaction.isRoleSelectMenu() &&
            session.view === "entrance" &&
            selected
          ) {
            const chosen = roleFields.find(
              (field) => field === session.setting,
            );
            requireCondition(chosen, "invalid");
            await entrance.setRole(guild, staff, chosen, selected);
          } else if (
            (action === "enable" || action === "disable") &&
            session.view === "logging" &&
            session.category
          ) {
            await logging.configure(guild.id, session.category as LogCategory, {
              enabled: action === "enable",
              language,
            });
          } else if (action === "clear" && session.view === "entrance") {
            requireCondition(
              session.setting === "unverified" ||
                session.setting === "testRole",
              "invalid",
            );
            await entrance.setRole(guild, staff, session.setting, null);
          } else if (action === "publicAz" && session.view === "entrance") {
            const config = await entrance.get(guild.id);
            await entrance.setPublicAz(guild, staff, !config.publicAz);
          } else if (
            action === "preview" &&
            session.view === "entrance" &&
            interaction.isButton()
          ) {
            const config = await entrance.get(guild.id);
            for (const slot of ["entrance", "verification"] as const)
              await interaction.followUp({
                ...entranceMessage(
                  config,
                  slot,
                  t(language, "preview"),
                  true,
                  !!registration,
                ),
                flags: MessageFlags.Ephemeral,
              });
            return;
          } else if (
            (action === "publish" && session.view === "entrance") ||
            (action === "test" &&
              session.view === "server" &&
              entrance.testMode)
          ) {
            requireCondition(interaction.isButton());
            const key = sessions.draft(session, action);
            const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
              new ButtonBuilder()
                .setStyle(ButtonStyle.Danger)
                .setCustomId(customId(session, "confirm", key))
                .setLabel(wording(language, "approve")),
            );
            await interaction.followUp({
              flags: MessageFlags.Ephemeral,
              content: t(
                language,
                action === "publish" ? "publishPrompt" : "testPrompt",
              ),
              components: [row],
            });
            return;
          } else if (action === "confirm" && interaction.isButton()) {
            const draft = token && sessions.consume(session, token);
            requireCondition(
              draft && (draft.kind === "publish" || draft.kind === "test"),
              "confirmationInvalid",
            );
            if (draft.kind === "publish")
              await entrance.publish(guild, staff, language, interaction.id);
            else
              await entrance.simulate(guild, staff, language, interaction.id);
            await interaction.editReply({
              content: t(
                language,
                draft.kind === "publish" ? "published" : "testDone",
              ),
              components: [],
              embeds: [],
            });
            return;
          } else if (action === "reconcile" && session.view === "server") {
            await entrance.reconcile(guild, staff);
          } else throw new Rejection("invalid");
        }
        session.revision++;
        const payload = await build(
          guild,
          language,
          session,
          allowed,
          actor as GuildMember,
        );
        await interaction.editReply({ ...payload, content: feedback ?? null });
      } catch (error) {
        if (action.startsWith("auto-") && !(error instanceof Rejection)) {
          logger.warn(
            { action, interactionId: interaction.id },
            "Auto Moderation interaction failed",
          );
          await notice(interaction, autoCopy(language, "invalid"));
          return;
        }
        if (action.startsWith("ann-")) {
          if (error instanceof AnnouncementChangedOutside) {
            await notice(
              interaction,
              announcementCopy(language, "changedOutside"),
            );
            return;
          }
          const issue = announcementStorageIssue(error);
          if (issue || error instanceof AnnouncementPanelError) {
            if (issue)
              logger.warn(
                { issue, action, interactionId: interaction.id },
                "Announcement storage unavailable",
              );
            const key =
              error instanceof AnnouncementPanelError ? error.copyKey : issue!;
            await notice(interaction, announcementCopy(language, key));
            return;
          }
          if (!(error instanceof Rejection)) {
            logger.warn(
              { action, interactionId: interaction.id },
              "Announcement request failed",
            );
            await notice(
              interaction,
              announcementCopy(language, "requestFailed"),
            );
            return;
          }
        }
        if (!(error instanceof Rejection)) throw error;
        if (error.reason === "denied" && interaction.guild) {
          await logging.enqueue(interaction.guild.id, {
            eventKey: "panel-denied:" + interaction.id,
            category: "command-logs",
            action: "commandDenied",
            actorId: interaction.user.id,
          });
        }
        await notice(
          interaction,
          error.reason === "denied"
            ? ui(
                language,
                session.view === "moderate"
                  ? "moderationDenied"
                  : "missingAccess",
              )
            : action.startsWith("ann-") && error.reason === "invalid"
              ? announcementCopy(language, "invalid")
              : wording(language, error.reason),
        );
      } finally {
        session.busy = false;
      }
    },
  };
}

function memberAllowedSection(view: PanelView) {
  return ["members", "role", "temporary", "moderate", "cases"].includes(view);
}
export function isPanelComponent(id: string) {
  return id.startsWith(sessionPrefix);
}
export function isPanelForm(id: string) {
  return id.split(":")[2]?.startsWith("form-") ?? false;
}
export type ManagerPanel = ReturnType<typeof createManagerPanel>;
