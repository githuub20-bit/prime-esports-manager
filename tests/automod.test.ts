import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import {
  Collection,
  MessageType,
  PermissionFlagsBits as P,
  PermissionsBitField,
  type Guild,
  type GuildMember,
  type ButtonInteraction,
  type ModalBuilder,
  type StringSelectMenuInteraction,
  type Message,
} from "discord.js";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import {
  detect,
  FloodTracker,
  languageOf,
  normalize,
  type Context,
} from "../src/automod/detect.js";
import {
  categories,
  defaults,
  policySchema,
  starterPunishment,
  type Policy,
} from "../src/automod/policy.js";
import { repository } from "../src/automod/repository.js";
import { createAutoModeration } from "../src/automod/service.js";
import { createManagementStore } from "../src/management/store.js";
import { renderPlayerNotification } from "../src/management/notifications.js";
import {
  auditEvents,
  operations,
  staffPolicies,
} from "../src/db/management.js";
import { autoPolicies, incidents } from "../src/db/automod.js";
import { createLogger } from "../src/logger.js";
import { autoPanel, copy } from "../src/automod/panel.js";
import { createSessions } from "../src/panel/session.js";

const guildId = "100000000000000001";
const owner = "100000000000000002";
const bot = "100000000000000003";
const user = "100000000000000004";
const channel = "100000000000000005";
const role = "100000000000000006";
const category = "100000000000000007";
const context = (text: string): Context => ({
  text,
  channel,
  user,
  roles: [role],
  category,
});
const rules = () => {
  const policy = structuredClone(defaults);
  for (const key of categories) policy.rules[key].enabled = true;
  return policy;
};

describe("Auto Moderation detection", () => {
  it.each(["FUCK", "бЛЯДЬ", "piece of shit", "ＦＵＣＫ", "f\u200buck"])(
    "matches exact Unicode words and phrases: %s",
    (text) => {
      expect(detect(rules(), context(text)).matches).toContainEqual(
        expect.objectContaining({ category: "words", confidence: 1 }),
      );
    },
  );
  it.each([
    "f.u.c.k",
    "f u c k",
    "fuuuck",
    "fuсk",
    "f@ck f0ck f1ck but f u c k",
    "pizda",
    "ѕafe and с у к а",
  ])("flags probable bypasses for review: %s", (text) => {
    expect(detect(rules(), context(text)).matches).toContainEqual(
      expect.objectContaining({
        category: "words",
        action: "review",
        reviewOnly: true,
      }),
    );
  });
  it.each([
    "Scunthorpe",
    "class assignment",
    "хуйняк",
    "Suka clan vs Prime",
    "railgun Hornet GG",
    "The fuchsia paint is ready.",
    "a grasshopper jumped",
    "https://example.com/fuck",
    "https://example.com/a",
    "фокусируйтесь на флаге",
    "She's an Essex player",
    "Tanki clan CUP on XP/BP",
  ])("keeps common benign phrases out of direct enforcement: %s", (text) => {
    expect(
      detect(rules(), context(text)).matches.some(
        (match) => match.category === "words" && !match.reviewOnly,
      ),
    ).toBe(false);
  });
  it("normalizes zero-width characters and accepts separately configured aggressive matching", () => {
    expect(normalize("Ｆｕ\u200bＣｋ")).toBe("fuck");
    const policy = rules();
    policy.settings.aggressive = false;
    expect(detect(policy, context("f.u.c.k")).matches).toEqual([]);
  });
  it("honors role, category, and term exemptions without suppressing unrelated matches", () => {
    const policy = rules();
    policy.exemptions.words = { ...policy.exemptions.global, roles: [role] };
    expect(
      detect(policy, { ...context("fuck"), usersMentioned: 8 }),
    ).toMatchObject({
      exemptions: ["words:words:role"],
      matches: [{ category: "mentions" }],
    });
    policy.exemptions.global.categories = [category];
    expect(
      detect(policy, { ...context("fuck"), usersMentioned: 8 }).matches,
    ).toEqual([]);
    policy.exemptions.global.categories = [];
    policy.exemptions.words = {
      ...policy.exemptions.global,
      terms: ["piece of shit"],
    };
    expect(
      detect(policy, context("piece of shit but fuck")).matches,
    ).toHaveLength(1);
    expect(detect(policy, context("piece of shit")).matches).toEqual([]);
    policy.channels.exclude = [channel];
    expect(detect(policy, context("fuck")).exemptions).toEqual([
      "channel-scope",
    ]);
  });
  it("uses lexical evidence and treats gaming, foreign, and mixed text conservatively", () => {
    const policy = rules();
    policy.language.channels[channel] = "en";
    expect(
      languageOf(
        "salam mən bu gün sizin ilə oyun oynamaq istəyirəm",
        policy.language,
      ).code,
    ).toBe("az");
    expect(
      languageOf("bonjour nous voulons jouer maintenant", policy.language).code,
    ).toBe("unknown");
    expect(
      languageOf("це український текст без російської лексики", policy.language)
        .code,
    ).toBe("unknown");
    expect(
      languageOf(
        "please come with your team привет давай играть сегодня",
        policy.language,
      ).code,
    ).toBe("mixed");
    expect(
      detect(policy, context("привет я хочу играть вместе давай сегодня"))
        .matches,
    ).toContainEqual(
      expect.objectContaining({ category: "language", action: "channel" }),
    );
    expect(
      detect(
        policy,
        context(
          "GG GL HF TCW XP BP Railgun Hornet Wasp Titan <@100000000000000004>",
        ),
      ).matches,
    ).toEqual([]);
  });
  it("parses destinations and rejects unsafe lookalikes when allow-only is enabled", () => {
    const policy = rules();
    policy.links = {
      ...policy.links,
      allow: ["example.com"],
      allowOnly: true,
      blockInvites: true,
      invites: ["ApprovedCode"],
      suspicious: true,
    };
    for (const text of [
      "https://example.com.ev.il/",
      "https://example.com@evil.example/",
      "https://exаmple.com",
      "https://example.com@EXAMPLE.com",
      "discord.gg/approvedcode",
    ])
      expect(
        detect(policy, context(text)).matches.some(
          (match) => match.category === "links",
        ),
      ).toBe(true);
    for (const text of ["https://EXAMPLE.com./path", "discord.gg/ApprovedCode"])
      expect(detect(policy, context(text)).matches).toEqual([]);
  });
  it("tracks flood, repeats, and similar content in per-channel windows", () => {
    const policy = { ...defaults.spam, messages: 3, identical: 2, similar: 2 };
    const tracker = new FloodTracker();
    expect(
      tracker.observe(
        context("this match starts in five minutes"),
        "first",
        policy,
        0,
      ),
    ).toBe(false);
    expect(
      tracker.observe(
        context("this match starts in five seconds"),
        "second",
        policy,
        1000,
      ),
    ).toBe(false);
    expect(
      tracker.observe(
        context("this match starts in five minutes now"),
        "third",
        policy,
        1500,
      ),
    ).toBe(true);
    expect(
      tracker.observe(
        context("this match starts in five minutes"),
        "fourth",
        policy,
        20_000,
      ),
    ).toBe(false);
    expect(
      tracker.observe(
        context("this match starts in five minutes"),
        "fifth",
        policy,
        20_100,
      ),
    ).toBe(true);
    expect(
      tracker.observe(
        { ...context("this match starts in five minutes"), channel: "other" },
        "sixth",
        policy,
        20_200,
      ),
    ).toBe(false);
    expect(detect(rules(), context("a\n".repeat(13))).matches).toContainEqual(
      expect.objectContaining({ category: "spam" }),
    );
  });
  it("respects mass-mention type and Discord's effective mention signal", () => {
    const policy = rules();
    policy.mentions.here = true;
    expect(detect(policy, context("@here")).matches).toEqual([]);
    expect(
      detect(policy, { ...context("@everyone"), massMention: true }).matches,
    ).toEqual([]);
    expect(
      detect(policy, { ...context("@here"), massMention: true }).matches,
    ).toContainEqual(expect.objectContaining({ category: "mentions" }));
  });
  it("rejects invalid scalable settings and provides private labels in all three languages", () => {
    expect(
      policySchema.safeParse({
        ...defaults,
        punishment: [{ days: 91, steps: [] }],
      }).success,
    ).toBe(false);
    expect(
      policySchema.safeParse({
        ...defaults,
        words: Array(501).fill(defaults.words[0]),
      }).success,
    ).toBe(false);
    expect(
      ["en", "ru", "az"].map((lang) =>
        copy(lang as "en" | "ru" | "az", "title"),
      ),
    ).toEqual(["Auto Moderation", "Автомодерация", "Avtomatik moderasiya"]);
  });
});

describe("Auto Moderation persistence and action orchestration", () => {
  const pg = new PGlite();
  const db = drizzle(pg);
  const store = createManagementStore(db as unknown as NodePgDatabase);
  const repo = repository(store, guildId);
  beforeAll(async () => {
    await migrate(db, {
      migrationsFolder: fileURLToPath(new URL("../drizzle", import.meta.url)),
    });
  }, 15_000);
  afterAll(() => pg.close());

  const staff = { guildId, userId: owner };
  function fixture() {
    const allowed = new PermissionsBitField([
      P.ViewChannel,
      P.ManageMessages,
      P.ModerateMembers,
      P.SendMessages,
      P.EmbedLinks,
    ]);
    const sendDM = vi.fn().mockResolvedValue({});
    const player = {
      id: user,
      permissions: new PermissionsBitField(0n),
      roles: { cache: new Collection([[role, {}]]) },
      moderatable: true,
      displayName: "Player",
      user: { id: user, bot: false, send: sendDM },
      communicationDisabledUntilTimestamp: 0,
      disableCommunicationUntil: vi.fn().mockResolvedValue({}),
    };
    const roles = {
      highest: { comparePositionTo: vi.fn().mockReturnValue(1) },
      cache: new Collection(),
    };
    const text = {
      id: channel,
      parentId: category,
      permissionsFor: () => allowed,
      isThread: () => false,
      isTextBased: () => true,
      isSendable: () => true,
      send: vi.fn().mockResolvedValue({}),
    };
    const client = {
      user: { id: bot, displayAvatarURL: () => null },
      users: { fetch: vi.fn().mockResolvedValue(player.user) },
    };
    const fetchChannel = vi.fn().mockResolvedValue(text);
    const guild = {
      id: guildId,
      name: "Prime Tanki eSports",
      ownerId: owner,
      client,
      roles: { fetch: vi.fn().mockResolvedValue(new Collection()) },
      channels: { fetch: fetchChannel },
      members: {
        me: { id: bot, permissions: allowed, roles },
        fetch: vi.fn(({ user: id }: { user: string }) =>
          Promise.resolve(
            id === owner
              ? {
                  id: owner,
                  roles,
                  permissions: new PermissionsBitField(P.Administrator),
                }
              : player,
          ),
        ),
      },
    };
    Object.assign(player, { guild });
    const message = (id: string, content = "fuck"): Message =>
      ({
        id,
        guildId,
        guild,
        client,
        channel: text,
        channelId: channel,
        author: player.user,
        member: player,
        mentions: {
          users: new Collection(),
          roles: new Collection(),
          everyone: false,
        },
        content,
        createdTimestamp: Date.now(),
        type: MessageType.Default,
        deletable: true,
        delete: vi.fn().mockResolvedValue({}),
        inGuild: () => true,
      }) as unknown as Message;
    return {
      guild: guild as unknown as Guild,
      player,
      message,
      sendDM,
      allowed,
      fetchChannel,
      text,
    };
  }
  async function configure(policy: Policy) {
    const { revision } = await repo.load();
    expect(await repo.save(revision, policy, owner, "test")).toBe(true);
  }
  const service = (intent = true) =>
    createAutoModeration(store, guildId, intent, createLogger("silent"), {
      actions: ["warn", "timeout"],
      defaultLanguage: "az",
      getLanguage: async () => undefined,
    });

  it("supports disabled defaults and checks out the generated schema with limited runtime grants", async () => {
    expect((await repo.load()).policy.mode).toBe("disabled");
    await pg.exec("create role prime_bot");
    await pg.exec(
      await readFile(
        new URL("../drizzle/grant-prime-bot.sql", import.meta.url),
        "utf8",
      ),
    );
    const { rows } = await pg.query<{ ddl: boolean; del: boolean }>(
      "select has_schema_privilege('prime_bot','prime_manager','create') as ddl, has_table_privilege('prime_bot','prime_manager.automod_incidents','delete') as del",
    );
    expect(rows[0]).toEqual({ ddl: false, del: false });
    const { guild, message } = fixture();
    const input = message("disabled");
    await service().process(input);
    expect(input.delete).not.toHaveBeenCalled();
    await expect(
      service(false).save(
        guild,
        staff,
        0,
        { ...defaults, mode: "active" },
        "mode",
        true,
      ),
    ).rejects.toThrow("confirmationInvalid");
  });
  it("isolates the simulator, records monitor-only incidents once and coordinates matches", async () => {
    const policy = rules();
    policy.mode = "monitor";
    policy.rules.words.action = "delete-warn";
    policy.mentions.here = true;
    await configure(policy);
    const { guild, message } = fixture();
    const auto = service();
    const sample = await auto.simulate(guild, staff, context("fuck"));
    expect(sample.action).toBe("delete-warn");
    expect(await db.select().from(incidents)).toHaveLength(0);
    const input = message("monitor", "fuck @here");
    input.mentions.everyone = true;
    await Promise.all([auto.process(input), auto.process(input)]);
    await service().process(input);
    expect(input.delete).not.toHaveBeenCalled();
    expect(await db.select().from(operations)).toHaveLength(0);
    expect(await repo.history({})).toMatchObject([
      {
        status: "monitored",
        matches: [{ category: "words" }, { category: "mentions" }],
      },
    ]);
  });
  it("confirms activation, reuses cases and sends a single localized warning before emergency disable", async () => {
    const policy = rules();
    policy.mode = "monitor";
    policy.rules.words.action = "delete-warn";
    await configure(policy);
    const auto = service();
    const { guild, message, sendDM } = fixture();
    const { revision } = await repo.load();
    await expect(
      auto.save(guild, staff, revision, { ...policy, mode: "active" }, "mode"),
    ).rejects.toThrow("confirmationInvalid");
    await auto.save(
      guild,
      staff,
      revision,
      { ...policy, mode: "active" },
      "mode",
      true,
    );
    const input = message("warn");
    await auto.process(input);
    await auto.process(input);
    expect(input.delete).toHaveBeenCalledOnce();
    expect(sendDM).toHaveBeenCalledOnce();
    expect(await db.select().from(operations)).toMatchObject([
      { kind: "warn", status: "successful", actorId: bot },
    ]);
    expect((await repo.stats())?.warnedToday).toBe(1);
    expect((await repo.stats())?.rules[0]?.category).toBe("words");
    await auto.save(
      guild,
      staff,
      revision,
      { ...policy, mode: "disabled" },
      "mode",
    );
    const safe = message("after-disable");
    await auto.process(safe);
    expect(safe.delete).not.toHaveBeenCalled();
  });
  it("stops an in-flight edit before dispatch when emergency disable is pressed", async () => {
    const policy = rules();
    policy.mode = "active";
    policy.rules.words.action = "delete";
    await configure(policy);
    const { guild, message, fetchChannel, text } = fixture();
    const auto = service();
    const request = message("edit-disable");
    const fetch = vi.fn().mockResolvedValue(request);
    const entered = Promise.withResolvers<void>();
    const resume = Promise.withResolvers<typeof text>();
    fetchChannel.mockImplementationOnce(() => {
      entered.resolve();
      return resume.promise;
    });
    const inFlight = auto.process(
      Object.assign(message("edit-disable", ""), { partial: true, fetch }),
    );
    try {
      await entered.promise;
      const { revision } = await repo.load();
      await auto.save(
        guild,
        staff,
        revision,
        { ...policy, mode: "disabled" },
        "mode",
      );
    } finally {
      resume.resolve(text);
      await inFlight;
    }
    expect(fetch).toHaveBeenCalledOnce();
    expect(request.delete).not.toHaveBeenCalled();
    expect((await repo.load()).policy.mode).toBe("disabled");
  });
  it("preserves a longer timeout and records Discord failures without applying later steps", async () => {
    const policy = rules();
    policy.mode = "active";
    policy.rules.words.action = "delete-timeout";
    await configure(policy);
    const { player, message } = fixture();
    player.communicationDisabledUntilTimestamp = Date.now() + 600_000;
    const auto = service();
    await auto.process(message("longer"));
    expect(player.disableCommunicationUntil).not.toHaveBeenCalled();
    const failed = message("discord-failed");
    vi.mocked(failed.delete).mockRejectedValueOnce(
      new Error("Discord unavailable"),
    );
    await auto.process(failed);
    expect((await repo.history({})).map((row) => row.status)).toContain(
      "failed",
    );
    expect(player.disableCommunicationUntil).not.toHaveBeenCalled();
  });
  it("fails closed on database failure, unauthorized actors, revoked grants, or hierarchy", async () => {
    const policy = rules();
    policy.mode = "active";
    policy.rules.words.action = "delete";
    await configure(policy);
    const { guild, message, player } = fixture();
    const auto = service();
    const delegate = { guildId, userId: user };
    await expect(auto.read(guild, delegate)).rejects.toThrow("denied");
    await db.insert(staffPolicies).values({
      guildId,
      roleId: role,
      capability: "automod.view",
      allowed: true,
    });
    expect((await auto.read(guild, delegate)).policy.words).toEqual([]);
    await db.update(staffPolicies).set({ allowed: false });
    await expect(auto.read(guild, delegate)).rejects.toThrow("denied");
    const match = message("hierarchy");
    player.permissions.add(P.Administrator);
    await auto.process(match);
    expect(match.delete).not.toHaveBeenCalled();
    player.permissions.remove(P.Administrator);
    await pg.exec(
      "alter table prime_manager.automod_policies rename to automod_policies_offline",
    );
    try {
      const offline = message("db-failed");
      await auto.process(offline);
      expect(offline.delete).not.toHaveBeenCalled();
    } finally {
      await pg.exec(
        "alter table prime_manager.automod_policies_offline rename to automod_policies",
      );
    }
    const recovered = message("db-recovered");
    await auto.process(recovered);
    expect(recovered.delete).toHaveBeenCalledOnce();
  });
  it("serializes escalation claims, preserves reviewed history and removes expired evidence", async () => {
    const policy = rules();
    policy.mode = "active";
    await configure(policy);
    const { revision } = await repo.load();
    const entry = {
      userId: "other",
      channelId: channel,
      point: true,
      severity: 2,
      matches: [
        { category: "words", severity: 2, seconds: 300, action: "log" },
      ] as const,
      status: "processing",
      action: "log" as const,
      evidence: "sanitized",
      evidenceUntil: new Date(0),
    };
    const replies = await Promise.all(
      ["concurrent-a", "concurrent-b"].map((messageId) =>
        repo.claim(
          revision,
          { ...entry, matches: [...entry.matches], messageId },
          starterPunishment[0],
        ),
      ),
    );
    expect(replies.map((reply) => reply?.step?.count).sort()).toEqual([1, 2]);
    const incidentId = replies[0]!.row.id;
    expect(
      await repo.review(incidentId, "false-positive", false, owner, "Reviewed"),
    ).toBe(true);
    expect(await repo.history({ id: incidentId }, true)).toMatchObject([
      { review: "false-positive", point: false, evidence: null },
    ]);
    await repo.cleanup();
    expect(
      (await db.select().from(incidents)).filter(
        (row) => row.id === incidentId,
      )[0]?.evidence,
    ).toBeNull();
    expect(
      (await db.select().from(auditEvents)).some(
        (row) =>
          row.action === "automod.review" && row.referenceId === incidentId,
      ),
    ).toBe(true);
    expect(await db.select().from(autoPolicies)).toHaveLength(1);
  });
  it("builds a localized Discord simulator form within component limits", async () => {
    const { guild } = fixture();
    const actor = { guild, id: owner } as GuildMember;
    const session = createSessions().open(guildId, owner);
    const ui = autoPanel(service());
    const select = {
      isStringSelectMenu: () => true,
      values: ["simulator"],
    } as unknown as StringSelectMenuInteraction;
    await ui.handle(select, actor, session, "az", "auto-tab");
    const showModal = vi.fn(async (modal: ModalBuilder) => modal.toJSON());
    const input = {
      isStringSelectMenu: () => false,
      isButton: () => true,
      showModal,
    } as unknown as ButtonInteraction;
    await expect(
      ui.handle(input, actor, session, "az", "auto-form-simulator"),
    ).resolves.toBe("modal");
    const modal = await showModal.mock.results[0]?.value;
    expect(modal.title).toBe("Nümunəni yoxla");
    expect(modal.components).toHaveLength(4);
  });
  it("renders EN, RU and AZ automatic notifications with case, action, and appeal", () => {
    const titles = {
      en: "Automatic Moderation",
      ru: "Автомодерация",
      az: "Avtomatik moderasiya",
    };
    for (const language of ["en", "ru", "az"] as const) {
      const notification = renderPlayerNotification(
        {
          id: "automatic",
          actorId: bot,
          targetId: user,
          kind: "warn",
          caseNumber: 123n,
          expiresAt: null,
          automatic: { category: "words", deleted: true },
          data: { channelId: channel },
        },
        language,
        { guildName: "Prime", playerName: "Player" },
        "https://example.com/appeal",
      ).toJSON();
      expect(notification.title).toContain(titles[language]);
      expect(notification.fields?.map((field) => field.value)).toContain(
        "#123",
      );
      expect(notification.description).toContain("https://example.com/appeal");
    }
  });
});
