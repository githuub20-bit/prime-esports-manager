import { createHash, randomUUID } from "node:crypto";
import { and, eq, sql } from "drizzle-orm";
import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ChannelType,
  DiscordAPIError,
  EmbedBuilder,
  PermissionFlagsBits as P,
  type Guild,
  type GuildMember,
} from "discord.js";
import type { Logger } from "pino";
import {
  entranceMessages,
  entranceSettings,
  type EntranceConfig,
  type EntranceCopy,
} from "../db/suite.js";
import type { Language } from "../localization.js";
import { t } from "../localization/suite.js";
import { createAudit } from "../management/audit.js";
import {
  destinationChannel,
  selectedRole,
  selectedTextChannel,
  member,
  requireCondition,
  safeUserText,
  textChannel,
} from "../management/discord.js";
import type { ManagementStore } from "../management/store.js";
import type { Logging } from "../logging/service.js";

export const finishVerificationId = "prime:verification:finish:v1";
export const officialSite = "https://esports.playprimetanki.com";
export const channelFields = [
  "entranceChannel",
  "rulesChannel",
  "verifyChannel",
  "verifyLogs",
] as const;
export const roleFields = ["verified", "unverified", "testRole"] as const;
export type ChannelField = (typeof channelFields)[number];
export type RoleField = (typeof roleFields)[number];
export type Slot = "entrance" | "verification";

export function validatePublicUrl(
  value: string,
  website: boolean,
): string | undefined {
  if (!value.trim()) return undefined;
  try {
    const url = new URL(value.trim());
    if (
      url.protocol !== "https:" ||
      url.username ||
      url.password ||
      url.port ||
      url.hash
    )
      return undefined;
    if (website)
      return url.origin === officialSite && url.pathname === "/" && !url.search
        ? officialSite
        : undefined;
    if (
      ![
        "cdn.discordapp.com",
        "media.discordapp.net",
        "esports.playprimetanki.com",
      ].includes(url.hostname)
    )
      return undefined;
    if (
      url.search &&
      ((!url.hostname.endsWith("discordapp.com") &&
        !url.hostname.endsWith("discordapp.net")) ||
        [...url.searchParams.keys()].some(
          (key) =>
            ![
              "ex",
              "is",
              "hm",
              "width",
              "height",
              "format",
              "quality",
            ].includes(key),
        ))
    )
      return undefined;
    return url.href.length <= 400 ? url.href : undefined;
  } catch {
    return undefined;
  }
}

export function entranceMessage(
  config: EntranceConfig,
  slot: Slot,
  marker: string,
  preview = false,
  selfService = false,
) {
  const languages: Language[] = config.publicAz
    ? ["en", "ru", "az"]
    : ["en", "ru"];
  const embed = new EmbedBuilder()
    .setColor(slot === "entrance" ? 0x2458b3 : 0x15856d)
    .setTitle("Prime Tank eSports")
    .setURL(config.official ?? officialSite)
    .setFooter({ text: marker });
  if (config.artwork) embed.setImage(config.artwork);
  for (const locale of languages) {
    const label =
      locale === "ru"
        ? "Русский"
        : locale === "az"
          ? "Azərbaycan dili"
          : "English";
    const copy = config.copy?.[locale];
    const value =
      slot === "entrance"
        ? [
            copy?.welcome ?? t(locale, "defaultWelcome"),
            copy?.rules ?? t(locale, "defaultRules"),
            config.rulesChannel ? "<#" + config.rulesChannel + ">" : "",
            config.verifyChannel ? "<#" + config.verifyChannel + ">" : "",
          ]
        : [
            copy?.instructions ?? "",
            ...(selfService
              ? [
                  {
                    en: "Select **Finish authorization** to confirm your Discord identity. Then submit your own current Prime Tanki nickname to request server access. Contact staff if it changes.",
                    ru: "Нажмите **Завершить авторизацию**, подтвердите аккаунт Discord и укажите свой текущий игровой ник Prime Tanki. Если ник изменится, обратитесь к сотрудникам.",
                    az: "**Avtorizasiyanı tamamla** düyməsi ilə Discord hesabınızı təsdiqləyin və Prime Tanki-dəki öz cari ləqəbinizi yazın. Ləqəb dəyişərsə, heyətə müraciət edin.",
                  }[locale],
                ]
              : [t(locale, "defaultVerify"), t(locale, "pending")]),
          ];
    embed.addFields({
      name: label,
      value: value.filter(Boolean).join("\n").slice(0, 1024),
    });
  }
  const components =
    slot === "verification"
      ? [
          new ActionRowBuilder<ButtonBuilder>().addComponents(
            new ButtonBuilder()
              .setCustomId(finishVerificationId)
              .setStyle(ButtonStyle.Success)
              .setLabel(
                languages
                  .map((locale) => t(locale, "finish"))
                  .join(" • ")
                  .slice(0, 80),
              )
              .setDisabled(preview),
          ),
        ]
      : [];
  return { embeds: [embed], components, allowedMentions: { parse: [] as [] } };
}

export function createEntrance(
  store: ManagementStore,
  logging: Logging,
  logger: Logger,
  testMode: boolean,
  testGuildId: string,
  beginDiscordOAuth?: (
    guildId: string,
    userId: string,
    onClose?: () => Promise<unknown>,
  ) => string | undefined | Promise<string | undefined>,
  selfService = false,
) {
  const db = store.db;
  const audit = createAudit(store, logger);

  async function get(guildId: string) {
    const [row] = await db
      .select()
      .from(entranceSettings)
      .where(eq(entranceSettings.guildId, guildId));
    return row?.config ?? {};
  }

  async function update(
    guild: Guild,
    actor: GuildMember,
    changes: Partial<Record<keyof EntranceConfig, string | boolean | null>>,
  ) {
    requireCondition(
      guild.id === testGuildId &&
        (actor.id === guild.ownerId || actor.permissions.has(P.Administrator)),
    );
    await store.initialize(guild.id);
    await db
      .insert(entranceSettings)
      .values({ guildId: guild.id })
      .onConflictDoNothing();
    // SQL merge takes the row lock and preserves concurrent changes to other fields.
    await db
      .update(entranceSettings)
      .set({
        config: sql`jsonb_strip_nulls(${entranceSettings.config} || ${JSON.stringify(changes)}::jsonb)`,
      })
      .where(eq(entranceSettings.guildId, guild.id));
    await audit(guild, {
      actorId: actor.id,
      category: "verification-logs",
      action: "entranceEdit",
      outcome: "successful",
    });
  }

  async function verifyChannel(guild: Guild, id: string) {
    const channel = await textChannel(guild, id);
    const bot = guild.members.me;
    requireCondition(
      bot &&
        (channel.type === ChannelType.GuildText ||
          channel.type === ChannelType.GuildAnnouncement) &&
        channel
          .permissionsFor(bot)
          .has([
            P.ViewChannel,
            P.SendMessages,
            P.EmbedLinks,
            P.ReadMessageHistory,
          ]),
      "invalid",
    );
    return channel;
  }

  async function findSlot(guildId: string, slot: Slot) {
    const [row] = await db
      .select()
      .from(entranceMessages)
      .where(
        and(
          eq(entranceMessages.guildId, guildId),
          eq(entranceMessages.slot, slot),
        ),
      );
    return row;
  }

  async function publishSlot(
    guild: Guild,
    config: EntranceConfig,
    slot: Slot,
    channelId: string,
  ) {
    const channel = await verifyChannel(guild, channelId);
    const marker =
      "Prime " +
      slot +
      " " +
      createHash("sha256")
        .update(guild.id + ":" + slot)
        .digest("hex")
        .slice(0, 16);
    const identity = and(
      eq(entranceMessages.guildId, guild.id),
      eq(entranceMessages.slot, slot),
    );
    const current = await findSlot(guild.id, slot);
    if (current) {
      requireCondition(
        current.channelId === channelId && current.state !== "sending",
        "conflict",
      );
      let message;
      if (current.messageId) {
        try {
          message = await channel.messages.fetch({
            message: current.messageId,
            force: true,
          });
        } catch (error) {
          if (!(error instanceof DiscordAPIError && error.code === 10008))
            throw error;
          // A separately deleted message is not recreated by refresh or update.
          requireCondition(false, "conflict");
        }
      } else {
        const history = await channel.messages.fetch({ limit: 100 });
        message = history.find(
          (row) =>
            row.author.id === guild.client.user.id &&
            row.embeds.some((embed) => embed.footer?.text === current.marker),
        );
      }
      requireCondition(
        message &&
          message.author.id === guild.client.user.id &&
          message.embeds.some((embed) => embed.footer?.text === current.marker),
        "conflict",
      );
      const [claimed] = await db
        .update(entranceMessages)
        .set({ state: "sending", updatedAt: new Date() })
        .where(
          and(
            identity,
            eq(entranceMessages.state, current.state),
            eq(entranceMessages.updatedAt, current.updatedAt),
          ),
        )
        .returning();
      requireCondition(claimed, "conflict");
      try {
        await message.edit(
          entranceMessage(config, slot, current.marker, false, selfService),
        );
        await db
          .update(entranceMessages)
          .set({ messageId: message.id, state: "ready", updatedAt: new Date() })
          .where(identity);
      } catch (error) {
        await db
          .update(entranceMessages)
          .set({ state: "uncertain", updatedAt: new Date() })
          .where(identity);
        throw error;
      }
      return;
    }

    const [claim] = await db
      .insert(entranceMessages)
      .values({
        guildId: guild.id,
        slot,
        channelId,
        state: "sending",
        marker,
        updatedAt: new Date(),
      })
      .onConflictDoNothing()
      .returning();
    requireCondition(claim, "conflict");
    try {
      const found = await channel.messages.fetch({ limit: 100 });
      const previous = found.find(
        (row) =>
          row.author.id === guild.client.user.id &&
          row.embeds.some((embed) => embed.footer?.text === marker),
      );
      const payload = entranceMessage(config, slot, marker, false, selfService);
      const message = previous
        ? await previous.edit(payload)
        : await channel.send({
            ...payload,
            nonce: randomUUID().replaceAll("-", "").slice(0, 24),
            enforceNonce: true,
          });
      await db
        .update(entranceMessages)
        .set({ messageId: message.id, state: "ready", updatedAt: new Date() })
        .where(identity);
    } catch (error) {
      await db
        .update(entranceMessages)
        .set({ state: "uncertain", updatedAt: new Date() })
        .where(identity);
      throw error;
    }
  }

  return {
    get,
    testMode,
    async preview(guildId: string) {
      const config = await get(guildId);
      return (["entrance", "verification"] as const).map((slot) => ({
        slot,
        embed: entranceMessage(
          config,
          slot,
          "prime-preview",
          true,
          selfService,
        ).embeds[0]!.toJSON(),
      }));
    },
    async bindings(guildId: string) {
      return db
        .select()
        .from(entranceMessages)
        .where(eq(entranceMessages.guildId, guildId));
    },
    async setChannel(
      guild: Guild,
      actor: GuildMember,
      field: ChannelField,
      id: string,
    ) {
      requireCondition(
        guild.id === testGuildId &&
          actor.guild.id === guild.id &&
          (actor.id === guild.ownerId ||
            actor.permissions.has(P.Administrator)),
      );
      if (field === "rulesChannel") await selectedTextChannel(guild, actor, id);
      else if (field !== "verifyLogs")
        await destinationChannel(guild, actor, id, true);
      if (field === "verifyLogs") {
        await logging.setChannel(guild, actor, "verification-logs", id);
        await logging.configure(guild.id, "verification-logs", {
          enabled: true,
        });
      }
      await update(guild, actor, { [field]: id });
    },
    async setRole(
      guild: Guild,
      actor: GuildMember,
      field: RoleField,
      id: string | null,
    ) {
      if (id) {
        const role = await selectedRole(guild, id);
        const config = await get(guild.id);
        requireCondition(
          role &&
            !role.managed &&
            role.id !== guild.id &&
            !roleFields.some((key) => key !== field && config[key] === id),
          "invalid",
        );
      } else
        requireCondition(
          field === "unverified" || field === "testRole",
          "invalid",
        );
      await update(guild, actor, { [field]: id });
    },
    async setText(
      guild: Guild,
      actor: GuildMember,
      language: Language,
      changes: EntranceCopy,
    ) {
      requireCondition(
        guild.id === testGuildId &&
          (actor.id === guild.ownerId ||
            actor.permissions.has(P.Administrator)),
      );
      requireCondition(
        Object.values(changes).every((value) => !value || safeUserText(value)),
        "invalid",
      );
      await store.initialize(guild.id);
      await db
        .insert(entranceSettings)
        .values({ guildId: guild.id })
        .onConflictDoNothing();
      const translated = Object.fromEntries(
        Object.entries(changes).filter(([, value]) => value),
      );
      await db
        .update(entranceSettings)
        .set({
          config: sql`jsonb_set(${entranceSettings.config},'{copy}',
        coalesce(${entranceSettings.config}->'copy','{}'::jsonb) || ${JSON.stringify({ [language]: translated })}::jsonb,true)`,
        })
        .where(eq(entranceSettings.guildId, guild.id));
      await audit(
        guild,
        {
          actorId: actor.id,
          category: "verification-logs",
          action: "entranceEdit",
          outcome: "successful",
        },
        language,
      );
    },
    async setLinks(
      guild: Guild,
      actor: GuildMember,
      website: string,
      banner: string,
    ) {
      const official = validatePublicUrl(website, true);
      const artwork = validatePublicUrl(banner, false);
      requireCondition(
        (!website.trim() || official) && (!banner.trim() || artwork),
        "invalid",
      );
      await update(guild, actor, {
        official: official ?? null,
        artwork: artwork ?? null,
      });
    },
    async setPublicAz(guild: Guild, actor: GuildMember, enabled: boolean) {
      await update(guild, actor, { publicAz: enabled });
    },
    async publish(
      guild: Guild,
      actor: GuildMember,
      language: Language,
      correlationId: string,
    ) {
      requireCondition(
        guild.id === testGuildId &&
          (actor.id === guild.ownerId ||
            actor.permissions.has(P.Administrator)),
      );
      const config = await get(guild.id);
      requireCondition(
        config.entranceChannel &&
          config.rulesChannel &&
          config.verifyChannel &&
          config.verified,
        "invalid",
      );
      const productionRole = await guild.roles.fetch(config.verified, {
        force: true,
      });
      requireCondition(
        productionRole &&
          productionRole.id !== guild.id &&
          !productionRole.managed &&
          productionRole.id !== config.testRole,
        "invalid",
      );
      await textChannel(guild, config.rulesChannel);
      await audit(
        guild,
        {
          actorId: actor.id,
          category: "verification-logs",
          action: "entrancePublish",
          outcome: "pending",
          correlationId,
        },
        language,
      );
      try {
        await publishSlot(guild, config, "entrance", config.entranceChannel);
        await publishSlot(guild, config, "verification", config.verifyChannel);
        await audit(
          guild,
          {
            actorId: actor.id,
            category: "verification-logs",
            action: "entrancePublish",
            outcome: "successful",
            correlationId,
          },
          language,
        );
      } catch (error) {
        await audit(
          guild,
          {
            actorId: actor.id,
            category: "verification-logs",
            action: "entrancePublish",
            outcome: "uncertain",
            correlationId,
          },
          language,
        );
        throw error;
      }
    },
    async reconcile(guild: Guild, actor: GuildMember) {
      for (const row of await this.bindings(guild.id)) {
        if (
          row.state === "ready" ||
          (row.state === "sending" &&
            Date.now() - row.updatedAt.getTime() < 5 * 60_000)
        )
          continue;
        const channel = await verifyChannel(guild, row.channelId);
        const matches = (await channel.messages.fetch({ limit: 100 })).filter(
          (message) =>
            message.author.id === guild.client.user.id &&
            message.embeds.some((embed) => embed.footer?.text === row.marker),
        );
        const found = matches.size === 1 ? matches.first() : undefined;
        if (found)
          await db
            .update(entranceMessages)
            .set({ messageId: found.id, state: "ready", updatedAt: new Date() })
            .where(
              and(
                eq(entranceMessages.guildId, guild.id),
                eq(entranceMessages.slot, row.slot),
                eq(entranceMessages.updatedAt, row.updatedAt),
              ),
            );
      }
      await audit(guild, {
        actorId: actor.id,
        category: "verification-logs",
        action: "entranceEdit",
        outcome: "successful",
      });
    },
    async publicRequest(
      guild: Guild,
      userId: string,
      channelId: string,
      messageId: string,
      correlationId: string,
      onClose?: () => Promise<unknown>,
    ) {
      requireCondition(guild.id === testGuildId);
      const published = await findSlot(guild.id, "verification");
      requireCondition(
        published?.state === "ready" &&
          published.channelId === channelId &&
          published.messageId === messageId,
        "invalid",
      );
      await logging.enqueue(guild.id, {
        eventKey: "verify:" + correlationId,
        category: "verification-logs",
        action: "verificationClick",
        actorId: userId,
        targetId: userId,
      });
      return beginDiscordOAuth?.(guild.id, userId, onClose);
    },
    async simulate(
      guild: Guild,
      actor: GuildMember,
      language: Language,
      interactionId: string,
    ) {
      requireCondition(
        testMode &&
          guild.id === testGuildId &&
          actor.guild.id === guild.id &&
          (actor.id === guild.ownerId ||
            actor.permissions.has(P.Administrator)),
      );
      const config = await get(guild.id);
      const roleId = config.testRole;
      requireCondition(
        roleId &&
          config.verified &&
          roleId !== config.verified &&
          roleId !== config.unverified &&
          roleId !== guild.id,
        "invalid",
      );
      const policies = await store.policies(guild.id);
      const [role, bot, channels, current] = await Promise.all([
        guild.roles.fetch(roleId, { force: true }),
        member(guild, guild.client.user.id),
        guild.channels.fetch(),
        member(guild, actor.id),
      ]);
      requireCondition(
        role &&
          bot &&
          current &&
          bot.permissions.has(P.ManageRoles) &&
          role.guild.id === guild.id &&
          !role.managed &&
          role.permissions.bitfield === 0n &&
          bot.roles.highest.comparePositionTo(role) > 0 &&
          (actor.id === guild.ownerId ||
            actor.roles.highest.comparePositionTo(role) > 0) &&
          !policies.protectedRoles.has(roleId) &&
          !policies.roles.some((policy) => policy.roleId === roleId) &&
          channels.every(
            (channel) => !channel?.permissionOverwrites.cache.has(roleId),
          ),
        "invalid",
      );
      const operation = await store.createOperation({
        guildId: guild.id,
        interactionId,
        actorId: actor.id,
        targetId: actor.id,
        kind: "verification-simulation",
        reason: "Isolated verification simulation",
        status: "running",
        subject: "verification-test:" + actor.id,
      });
      requireCondition(operation, "conflict");
      await audit(
        guild,
        {
          actorId: actor.id,
          targetId: actor.id,
          category: "verification-logs",
          action: "verificationTest",
          outcome: "pending",
          referenceId: operation.id,
        },
        language,
      );
      try {
        if (!current.roles.cache.has(roleId))
          await current.roles.add(
            role,
            "Prime isolated verification simulation",
          );
        const completed = await store.completeOperation(
          guild.id,
          operation.id,
          { status: "successful", result: "simulation-only" },
          {
            guildId: guild.id,
            actorId: actor.id,
            targetId: actor.id,
            category: "verification-logs",
            action: "verificationTest",
            outcome: "successful",
            referenceId: operation.id,
            state: { roleId, simulated: true },
          },
        );
        await audit.deliver(guild, completed.audit, language);
      } catch (error) {
        await store.updateOperation(guild.id, operation.id, "running", {
          status: "uncertain",
          result: "simulation-error",
        });
        await audit(
          guild,
          {
            actorId: actor.id,
            targetId: actor.id,
            category: "verification-logs",
            action: "verificationTest",
            outcome: "uncertain",
            referenceId: operation.id,
          },
          language,
        );
        throw error;
      }
    },
  };
}
export type Entrance = ReturnType<typeof createEntrance>;
