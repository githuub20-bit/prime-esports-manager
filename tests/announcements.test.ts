import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { eq } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import {
  ChannelType,
  Collection,
  DiscordAPIError,
  EmbedBuilder,
  PermissionsBitField,
  type Guild,
} from "discord.js";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import {
  announcementPayload,
  publicationId,
  validateDraft,
  type AnnouncementDraft,
} from "../src/announcements/draft.js";
import {
  announcementStorageIssue,
  createAnnouncements,
} from "../src/announcements/service.js";
import {
  announcementCopy,
  defaultTemplateNames,
} from "../src/announcements/copy.js";
import { createManagementStore } from "../src/management/store.js";
import {
  announcementMessages,
  announcementTemplates,
} from "../src/db/announcements.js";
import { entranceMessages } from "../src/db/suite.js";
import { auditEvents, staffPolicies } from "../src/db/management.js";
import { createSessions, panelViews } from "../src/panel/session.js";
import { panelLayout } from "../src/panel/presentation.js";
import { announcementPanel } from "../src/announcements/panel.js";

const guildId = "100000000000000001";
const ownerId = "100000000000000002";
const botId = "100000000000000003";
const outsider = "100000000000000004";
const channelId = "100000000000000005";
const anotherChannel = "100000000000000006";
const messageId = "100000000000000007";
const staffRoleId = "100000000000000008";
const plain = { type: "text", content: "**Tournament starts at 8**" } as const;

describe("announcement content and capabilities", () => {
  it("suppresses all mentions by default and only allows explicitly approved mass mentions", () => {
    const draft = {
      type: "text",
      content: "@everyone @here <@&100000000000000005> <@100000000000000004>",
    } as const;
    expect(announcementPayload(draft).allowedMentions).toEqual({
      parse: [],
      roles: [],
      users: [],
      repliedUser: false,
    });
    expect(announcementPayload(draft, true).allowedMentions).toMatchObject({
      parse: ["everyone"],
      roles: [channelId],
      users: [],
    });
  });

  it("enforces per-field and total limits and allows HTTPS images and link buttons", () => {
    const draft: AnnouncementDraft = {
      type: "embed",
      content: "",
      title: "Finals",
      image: "https://example.com/final.png",
      links: [{ label: "Schedule", url: "https://example.com/schedule" }],
    };
    expect(validateDraft(draft)).toBe(true);
    expect(
      announcementPayload(draft).components[0]?.toJSON().components,
    ).toHaveLength(1);
    expect(
      validateDraft({ ...draft, image: "http://example.com/final.png" }),
    ).toBe(false);
    expect(
      validateDraft({
        ...draft,
        description: "a".repeat(4096),
        footer: "b".repeat(2048),
      }),
    ).toBe(false);
    expect(
      validateDraft({
        ...draft,
        links: Array.from({ length: 6 }, () => ({
          label: "Link",
          url: "https://example.com",
        })),
      }),
    ).toBe(false);
    expect(validateDraft({ type: "text", content: "" })).toBe(false);
  });

  it("rejects cross-guild links and keeps Manager drafts owner-bound", () => {
    expect(
      publicationId(
        `https://discord.com/channels/${guildId}/${channelId}/${messageId}`,
        guildId,
      ),
    ).toEqual({ channelId, messageId });
    expect(
      publicationId(
        `https://discord.com/channels/${outsider}/${channelId}/${messageId}`,
        guildId,
      ),
    ).toBeUndefined();
    const sessions = createSessions();
    const session = sessions.open(guildId, ownerId);
    session.announcement = { draft: plain, page: 0, filters: {} };
    expect(sessions.get(session.id, guildId, outsider)).toBeUndefined();
    expect(
      sessions.get(session.id, guildId, ownerId)?.announcement?.draft,
    ).toEqual(plain);
    expect(panelViews).toContain("announcements");
    for (const language of ["en", "ru", "az"] as const)
      expect(announcementCopy(language, "title")).toBeTruthy();
    expect(defaultTemplateNames).toHaveLength(10);
  });
});

describe("announcements with the migrated database", () => {
  const pg = new PGlite();
  const db = drizzle(pg);
  const store = createManagementStore(db as unknown as NodePgDatabase);
  const service = createAnnouncements(store, async (guild, event) => {
    const row = await store.audit({ ...event, guildId: guild.id });
    if (!row) throw new Error("Missing audit row");
    return row;
  });
  beforeAll(async () => {
    await migrate(db, {
      migrationsFolder: fileURLToPath(new URL("../drizzle", import.meta.url)),
    });
  }, 15_000);
  afterAll(() => pg.close());

  function fixture() {
    const send = vi.fn(async () => ({ id: messageId, createdAt: new Date() }));
    const edit = vi.fn(async () => undefined);
    const remove = vi.fn(async () => undefined);
    const discordMessage = { author: { id: botId }, edit, delete: remove };
    const fetchMessage = vi.fn(async () => discordMessage);
    const channel = {
      id: channelId,
      name: "test-announcements",
      guildId,
      type: ChannelType.GuildText,
      permissionsFor: () => ({ has: () => true }),
      isSendable: () => true,
      send,
      messages: { fetch: fetchMessage },
    };
    const guild = {
      id: guildId,
      ownerId,
      client: { user: { id: botId } },
      channels: {
        fetch: async (id?: string) =>
          id
            ? id === channelId
              ? channel
              : null
            : new Collection([[channelId, channel]]),
      },
    } as unknown as Guild;
    Object.assign(guild, {
      members: {
        me: { id: botId, guild },
        fetch: async ({ user }: { user: string }) => ({
          id: user,
          guild,
          roles: {
            cache: new Collection(user === outsider ? [[staffRoleId, {}]] : []),
          },
          permissions: new PermissionsBitField(),
        }),
      },
    });
    return { guild, send, edit, remove, discordMessage, fetchMessage };
  }

  it("requires authorization and an allowlisted channel before any Discord write", async () => {
    const { guild, send } = fixture();
    const request = {
      action: "send",
      key: randomUUID(),
      channelId,
      draft: plain,
      allowMass: false,
    } as const;
    await expect(service.execute(guild, outsider, request)).rejects.toThrow(
      "denied",
    );
    await expect(
      service.execute(guild, ownerId, {
        ...request,
        channelId: anotherChannel,
      }),
    ).rejects.toThrow("denied");
    expect(send).not.toHaveBeenCalled();
  });

  it("publishes once under concurrent confirmation, edits once per revision and protects non-owned and internal messages", async () => {
    const { guild, send, edit, remove, discordMessage, fetchMessage } =
      fixture();
    await service.setChannels(guild, ownerId, [channelId]);
    const request = {
      action: "send",
      key: randomUUID(),
      channelId,
      draft: plain,
      allowMass: false,
    } as const;
    const attempts = await Promise.allSettled([
      service.execute(guild, ownerId, request),
      service.execute(guild, ownerId, request),
    ]);
    expect(attempts.filter((x) => x.status === "fulfilled")).toHaveLength(1);
    expect(send).toHaveBeenCalledOnce();
    const row = await service.lookup(
      guild,
      ownerId,
      messageId,
      "announcement.edit",
    );
    expect(row).toMatchObject({ status: "published", actorId: ownerId });
    await db.insert(entranceMessages).values({
      guildId,
      channelId,
      slot: "verification",
      state: "ready",
      marker: "fixture",
      messageId,
    });
    const editing = {
      action: "edit",
      existing: row,
      key: randomUUID(),
      channelId,
      draft: { type: "embed", content: "", title: "Schedule" },
      allowMass: false,
    } as const;
    await expect(service.execute(guild, ownerId, editing)).rejects.toThrow(
      "denied",
    );
    await db
      .delete(entranceMessages)
      .where(eq(entranceMessages.guildId, guildId));
    await service.execute(guild, ownerId, editing);
    expect(edit).toHaveBeenCalledOnce();
    await expect(
      service.execute(guild, ownerId, { ...editing, key: randomUUID() }),
    ).rejects.toThrow("conflict");
    const updated = await service.lookup(
      guild,
      ownerId,
      messageId,
      "announcement.delete",
    );
    discordMessage.author.id = outsider;
    await expect(
      service.execute(guild, ownerId, {
        ...editing,
        action: "delete",
        existing: updated,
        key: randomUUID(),
      }),
    ).rejects.toThrow("denied");
    expect(remove).not.toHaveBeenCalled();
    await db
      .update(announcementMessages)
      .set({ status: "published" })
      .where(eq(announcementMessages.id, row.id));
    discordMessage.author.id = botId;
    const current = await service.lookup(
      guild,
      ownerId,
      messageId,
      "announcement.delete",
    );
    fetchMessage.mockRejectedValueOnce(
      new DiscordAPIError(
        { code: 10008, message: "Unknown Message" },
        10008,
        404,
        "GET",
        "https://discord.com",
        { body: undefined, files: undefined },
      ),
    );
    expect(
      (await service.lookup(guild, ownerId, messageId, "announcement.history"))
        .status,
    ).toBe("missing");
    await db
      .update(announcementMessages)
      .set({ status: "published" })
      .where(eq(announcementMessages.id, current.id));
    await service.execute(guild, ownerId, {
      ...editing,
      action: "delete",
      existing: current,
      key: randomUUID(),
    });
    expect(remove).toHaveBeenCalledOnce();
    const history = await service.history(
      guild,
      ownerId,
      { channel: channelId, actor: ownerId, status: "deleted" },
      0,
    );
    expect(history[0]).toMatchObject({
      messageId,
      deleterId: ownerId,
      editorId: ownerId,
    });
    const records = await db
      .select()
      .from(auditEvents)
      .where(eq(auditEvents.category, "announcement-logs"));
    expect(records).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          action: "announcement.delete",
          outcome: "successful",
        }),
      ]),
    );
  });

  it("records definitive Discord rejection without publishing and persists custom templates", async () => {
    const { guild, send } = fixture();
    await service.setChannels(guild, ownerId, [channelId]);
    const key = randomUUID();
    send.mockRejectedValueOnce(
      new DiscordAPIError(
        { code: 50013, message: "Missing Permissions" },
        50013,
        403,
        "POST",
        "https://discord.com",
        { files: undefined, body: undefined },
      ),
    );
    const request = {
      action: "send",
      key,
      channelId,
      draft: plain,
      allowMass: false,
    } as const;
    await expect(
      service.execute(guild, ownerId, request),
    ).rejects.toMatchObject({ code: 50013 });
    expect(
      (
        await db
          .select()
          .from(announcementMessages)
          .where(eq(announcementMessages.id, key))
      )[0],
    ).toMatchObject({ status: "failed" });
    await expect(service.execute(guild, ownerId, request)).rejects.toThrow(
      "conflict",
    );
    const row = await service.saveTemplate(guild, ownerId, plain, "Schedule");
    const freshService = createAnnouncements(
      store,
      async (guild, event) =>
        (await store.audit({ ...event, guildId: guild.id }))!,
    );
    expect(await freshService.templates(guildId)).toContainEqual(row);
    await freshService.saveTemplate(guild, ownerId, plain, "New Name", row.id);
    const copy = await freshService.saveTemplate(guild, ownerId, plain, "Copy");
    await freshService.deleteTemplate(guild, ownerId, row.id);
    expect(await db.select().from(announcementTemplates)).toEqual([copy]);
  });

  it("separates embed publication, plain publication and mass mentions for a non-administrator", async () => {
    const { guild, send } = fixture();
    await service.setChannels(guild, ownerId, [channelId]);
    await db.insert(staffPolicies).values({
      guildId,
      roleId: staffRoleId,
      capability: "announcement.embed",
      allowed: true,
    });
    const request = {
      action: "send",
      key: randomUUID(),
      channelId,
      allowMass: false,
      draft: plain,
    } as const;
    await expect(service.execute(guild, outsider, request)).rejects.toThrow(
      "denied",
    );
    const embed = {
      ...request,
      draft: { type: "embed", content: "@everyone", title: "Finals" },
    } as const;
    await expect(
      service.execute(guild, outsider, { ...embed, allowMass: true }),
    ).rejects.toThrow("denied");
    send.mockResolvedValueOnce({ id: anotherChannel, createdAt: new Date() });
    await service.execute(guild, outsider, embed);
    expect(send).toHaveBeenCalledWith(
      expect.objectContaining({
        allowedMentions: {
          parse: [],
          roles: [],
          users: [],
          repliedUser: false,
        },
        embeds: [expect.anything()],
      }),
    );
  });

  it("composes and cancels a private preview within Discord's five-row limit", async () => {
    const { guild, send } = fixture();
    const panel = announcementPanel(service);
    const session = createSessions().open(guildId, ownerId);
    session.view = "announcements";
    session.announcement = {
      section: "embed",
      channelId,
      draft: {
        type: "embed",
        content: "@everyone",
        title: "Finals",
        links: [{ label: "Schedule", url: "https://example.com" }],
      },
      page: 0,
      filters: {},
    };
    const base = () =>
      panelLayout(
        "en",
        session,
        new EmbedBuilder().setTitle("Announcements"),
        false,
        false,
        false,
      );
    const select = {
      isAnySelectMenu: () => true,
      isStringSelectMenu: () => true,
      values: ["preview"],
    } as never;
    await panel.handle(
      select,
      guild,
      session,
      "en",
      () => true,
      "ann-form",
      String(session.revision),
    );
    const preview = await panel.render(
      guild,
      session,
      "en",
      () => true,
      base(),
    );
    expect(preview.components.length).toBeLessThanOrEqual(5);
    for (const row of preview.components)
      expect(row.toJSON().components.length).toBeGreaterThan(0);
    expect(preview.embeds[0]?.toJSON().title).toBe("Finals");
    expect(preview.allowedMentions.parse).toEqual([]);
    await panel.handle(
      { isAnySelectMenu: () => false } as never,
      guild,
      session,
      "en",
      () => true,
      "ann-cancel",
      String(session.revision),
    );
    expect(session.announcement.preview).toBeUndefined();
    expect(session.announcement.draft?.title).toBe("Finals");
    expect(send).not.toHaveBeenCalled();
  });

  it.each(["en", "ru", "az"] as const)(
    "configures a destination, composes, previews and publishes text and embeds in %s",
    async (language) => {
      const { guild, send } = fixture();
      await service.setChannels(guild, ownerId, []);
      const panel = announcementPanel(service);
      const session = createSessions().open(guildId, ownerId);
      session.view = "announcements";
      const render = () =>
        panel.render(
          guild,
          session,
          language,
          () => true,
          panelLayout(
            language,
            session,
            new EmbedBuilder().setTitle("Announcements"),
            false,
            false,
            true,
          ),
        );
      const handle = (action: string, input = {}) =>
        panel.handle(
          {
            isAnySelectMenu: () => false,
            isStringSelectMenu: () => false,
            isModalSubmit: () => false,
            isButton: () => false,
            ...input,
          } as never,
          guild,
          session,
          language,
          () => true,
          action,
          String(session.revision),
        );
      const select = (action: string, value: string, input = {}) =>
        handle(action, {
          isAnySelectMenu: () => true,
          isStringSelectMenu: () => true,
          values: [value],
          ...input,
        });
      const submit = (form: string, values: Record<string, string>) =>
        handle("ann-submit-" + form, {
          isModalSubmit: () => true,
          fields: { getTextInputValue: (id: string) => values[id] ?? "" },
        });
      const sections = async () =>
        (await render()).components.flatMap((row) => row.toJSON().components);

      await select("ann-menu", "send");
      expect((await render()).embeds[0]?.toJSON().description).toBe(
        announcementCopy(language, "noChannels"),
      );
      expect(await sections()).toContainEqual(
        expect.objectContaining({
          custom_id: expect.stringContaining(":ann-settings:"),
        }),
      );
      await expect(select("ann-form", "preview")).rejects.toThrow(
        "chooseDestination",
      );
      await handle("ann-settings", { isButton: () => true });
      const showModal = vi.fn(
        async (modal: { toJSON: () => { components: unknown[] } }) => {
          expect(modal.toJSON().components.length).toBeGreaterThan(0);
          expect(modal.toJSON().components.length).toBeLessThanOrEqual(5);
        },
      );
      await select("ann-form", "allowlist", { showModal });
      await submit("allowlist", { value: channelId });
      for (const [index, section] of ["send", "embed"].entries()) {
        await select("ann-menu", section);
        expect(await sections()).toContainEqual(
          expect.objectContaining({
            custom_id: expect.stringContaining(":ann-channel:"),
            options: [expect.objectContaining({ value: channelId })],
          }),
        );
        await expect(select("ann-channel", anotherChannel)).rejects.toThrow(
          "channelUnavailable",
        );
        await select("ann-channel", channelId);
        const form = section === "send" ? "content" : "body";
        await select("ann-form", form, { showModal });
        await submit(form, {
          content: plain.content,
          title: "Finals",
          color: "gold",
        });
        await select("ann-form", "preview");
        expect((await render()).components.length).toBeLessThanOrEqual(5);
        send.mockResolvedValueOnce({
          id: (
            BigInt(messageId) +
            BigInt(100 + ["en", "ru", "az"].indexOf(language) * 2 + index)
          ).toString(),
          createdAt: new Date(),
        });
        await expect(
          handle("ann-confirm", { isButton: () => true }),
        ).resolves.toBe("success");
      }
      expect(showModal).toHaveBeenCalledTimes(3);
      expect(send).toHaveBeenCalledTimes(2);
    },
  );

  it("recognizes PostgreSQL deployment errors wrapped by Drizzle", () => {
    expect(
      announcementStorageIssue(
        new Error("query failed", { cause: { code: "42P01" } }),
      ),
    ).toBe("migrationRequired");
    expect(
      announcementStorageIssue(
        new Error("query failed", { cause: { code: "42501" } }),
      ),
    ).toBe("storagePermissions");
    expect(announcementStorageIssue(new Error("other"))).toBeUndefined();
  });
});
