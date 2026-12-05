import {
  channelMention,
  panelEntries,
  panelLink,
  panelStarter,
  parsePanelEntry,
} from "../src/announcements/studio.js";
import {
  readStudioImage,
  studioImageExtension,
} from "../src/announcements/media.js";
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
  MessageFlags,
  PermissionsBitField,
  type Guild,
  type Interaction,
} from "discord.js";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import {
  announcementPayload,
  presets,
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
import { createInteractionRouter } from "../src/discord/router.js";
import { createLogger } from "../src/logger.js";
import { createLogging } from "../src/logging/service.js";
import { createManagement } from "../src/management/service.js";
import { createManagerPanel } from "../src/panel/service.js";
import { createEntrance } from "../src/verification/entrance.js";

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
    expect(defaultTemplateNames).toHaveLength(15);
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
      name: "Studio test guild",
      memberCount: 3,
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
      roles: {
        cache: new Collection(),
        fetch: async (id: string) => ({ id, guild, managed: false }),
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
    expect(await freshService.template(guild, ownerId, row.id)).toEqual(row);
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
    await service.setStaffPermission(
      guild,
      ownerId,
      staffRoleId,
      "announcement.embed",
      false,
    );
    await expect(
      service.execute(guild, outsider, { ...embed, key: randomUUID() }),
    ).rejects.toThrow("denied");
    expect(send).toHaveBeenCalledOnce();
    await service.setStaffPermission(
      guild,
      ownerId,
      staffRoleId,
      "announcement.embed",
      true,
    );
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

  it("manages previews, named fields, layouts, buttons and bilingual panel entries", async () => {
    const { guild } = fixture();
    const studio = announcementPanel(service);
    const session = createSessions().open(guildId, ownerId);
    session.view = "announcements";
    session.announcement = {
      section: "panels",
      draft: panelStarter("links"),
      channelId,
      page: 0,
      filters: {},
    };
    const act = (action: string, input: object = {}) =>
      studio.handle(
        {
          isAnySelectMenu: () => false,
          isButton: () => true,
          ...input,
        } as never,
        guild,
        session,
        "az",
        () => true,
        "ann-" + action,
        String(session.revision),
      );
    const select = (action: string, value: string) =>
      act(action, {
        isAnySelectMenu: () => true,
        isStringSelectMenu: () => true,
        isButton: () => false,
        values: [value],
      });
    const submit = (form: string, values: Record<string, string>) =>
      act("submit-" + form, {
        isButton: () => false,
        isModalSubmit: () => true,
        fields: { getTextInputValue: (id: string) => values[id] ?? "" },
      });
    const render = async () => {
      const layout = await studio.render(
        guild,
        session,
        "az",
        () => true,
        panelLayout(
          "az",
          session,
          new EmbedBuilder().setTitle("Studio"),
          false,
          false,
          false,
        ),
      );
      expect(layout.components.length).toBeLessThanOrEqual(5);
      for (const row of layout.components)
        expect(row.toJSON().components.length).toBeLessThanOrEqual(5);
      return layout;
    };
    await act("editor-field");
    await select("item", "1");
    await act("item-up");
    await act("item-layout");
    expect(session.announcement.draft?.fields?.[0]).toMatchObject({
      name: "Additionally | Дополнительно",
      inline: false,
    });
    await act("entries");
    await submit("entry-add", {
      name: "Rules | Правила",
      value: "https://example.com/rules",
    });
    expect((await render()).embeds[0]?.toJSON().fields?.[0]?.value).toContain(
      "[Rules | Правила](https://example.com/rules)",
    );
    await act("entries-back");
    await act("editor-link");
    await submit("link", {
      name: "Schedule",
      value: "https://example.com/schedule",
      emoji: "📅",
    });
    await submit("link", { name: "Rules", value: "https://example.com/rules" });
    await select("item", "1");
    await act("item-up");
    await submit("link-edit", {
      name: "Official Rules",
      value: "https://example.com/rules",
    });
    expect(
      (await render()).components.at(-1)?.toJSON().components,
    ).toMatchObject([
      { label: "Official Rules" },
      { label: "Schedule", emoji: { name: "📅" } },
    ]);
    await expect(
      submit("link-edit", { name: "Invalid", value: "javascript:alert(1)" }),
    ).rejects.toThrow("invalid");
    await act("editor-back");
    await act("preview");
    expect((await render()).embeds[0]?.toJSON().title).toBe("Links | Ссылки");
    const directory = panelStarter("directory");
    session.announcement.draft = directory;
    delete session.announcement.preview;
    await act("editor-field");
    await select("item", "0");
    await act("entries");
    await act("submit-entry-add", {
      isButton: () => false,
      isModalSubmit: () => true,
      guildId,
      fields: {
        getTextInputValue: (id: string) =>
          id === "english" ? "Rules" : "Правила",
        getSelectedChannels: () =>
          new Collection([[channelId, { id: channelId }]]),
      },
    });
    expect((await render()).embeds[0]?.toJSON().fields?.[0]?.value).toBe(
      "• " + channelMention(channelId) + " · Rules | Правила",
    );
    expect(
      parsePanelEntry(
        panelEntries(session.announcement.draft.fields![0]!.value)[0]!,
      ),
    ).toEqual({
      channelId,
      english: "Rules",
      russian: "Правила",
    });
  });

  it("renders separate Discord component IDs for built-in and saved templates", async () => {
    const { guild } = fixture();
    await service.saveTemplate(guild, ownerId, plain, "Preview template");
    const studio = announcementPanel(service);
    const session = createSessions().open(guildId, ownerId);
    session.view = "announcements";
    session.announcement = { section: "templates", page: 0, filters: {} };
    const view = await studio.render(
      guild,
      session,
      "ru",
      () => true,
      panelLayout(
        "ru",
        session,
        new EmbedBuilder().setTitle("Studio"),
        false,
        false,
        false,
      ),
    );
    const options = view.components
      .flatMap((row) => row.toJSON().components)
      .filter((component) => "options" in component);
    expect(options).toHaveLength(2);
    expect(new Set(options.map((component) => component.custom_id)).size).toBe(
      2,
    );
    expect(options[0]?.options).toHaveLength(16);
    await studio.handle(
      {
        isAnySelectMenu: () => true,
        isButton: () => false,
        isStringSelectMenu: () => true,
        values: ["default-14"],
      } as never,
      guild,
      session,
      "ru",
      () => true,
      "ann-template-built-in",
      String(session.revision),
    );
    expect(session.announcement.draft?.panelKind).toBe("directory");
  });

  it("validates media uploads and emits a Discord attachment reference", () => {
    const png = Buffer.from("89504e470d0a1a0a0000000000000000", "hex");
    expect(studioImageExtension(png)).toBe("png");
    expect(
      studioImageExtension(Buffer.from("<script>alert(1)</script>")),
    ).toBeUndefined();
    expect(
      panelLink("Rules", "https://user:secret@example.com"),
    ).toBeUndefined();
    const imageDraft: AnnouncementDraft = {
      type: "text",
      content: "",
      uploadedImage: png.toString("base64"),
    };
    expect(validateDraft(imageDraft)).toBe(true);
    const payload = announcementPayload(imageDraft);
    expect(payload.files?.[0]?.attachment).toEqual(png);
    expect(payload.embeds[0]?.toJSON().image?.url).toBe(
      "attachment://studio-image.png",
    );
    expect(
      validateDraft({ ...imageDraft, image: "https://example.com/image.png" }),
    ).toBe(false);
  });

  it("rejects external edits while preserving publication ownership and records", async () => {
    const { guild, send, fetchMessage, edit, remove } = fixture();
    const externalMessageId = (BigInt(messageId) + 500n).toString();
    await service.setChannels(guild, ownerId, [channelId]);
    send.mockResolvedValueOnce({
      id: externalMessageId,
      createdAt: new Date(),
    });
    await service.execute(guild, ownerId, {
      key: randomUUID(),
      channelId,
      draft: plain,
      allowMass: false,
      action: "send",
    });
    const original = await service.lookup(
      guild,
      ownerId,
      externalMessageId,
      "announcement.delete",
    );
    const externallyEdited = {
      author: { id: guild.client.user.id },
      editedTimestamp: Date.now(),
      content: "Externally changed",
      edit,
      delete: remove,
    };
    fetchMessage.mockResolvedValueOnce(externallyEdited);
    await expect(
      service.execute(guild, ownerId, {
        key: randomUUID(),
        channelId,
        draft: plain,
        allowMass: false,
        action: "delete",
        existing: original,
      }),
    ).rejects.toMatchObject({
      constructor: expect.objectContaining({
        name: "AnnouncementChangedOutside",
      }),
    });
    expect(remove).not.toHaveBeenCalled();
    expect(
      await service.historyDetail(guild, ownerId, original.id),
    ).toMatchObject({
      actorId: ownerId,
      messageId: externalMessageId,
      status: "published",
    });
  });

  it("downloads only bounded images from Discord's attachment CDN", async () => {
    const data = Buffer.from("89504e470d0a1a0a0000000000000000", "hex");
    const file = {
      size: data.length,
      width: 16,
      height: 16,
      contentType: "image/png",
      url: "https://cdn.discordapp.com/attachments/1/2/studio.png",
    } as Parameters<typeof readStudioImage>[0];
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(new Response(data));
    try {
      expect(
        await readStudioImage({
          ...file,
          url: "https://cdn.discordapp.com.example/attachments/1/2/a.png",
        }),
      ).toBeUndefined();
      expect(await readStudioImage({ ...file, size: 262145 })).toBeUndefined();
      expect(fetchMock).not.toHaveBeenCalled();
      expect(await readStudioImage(file)).toBe(data.toString("base64"));
      expect(fetchMock).toHaveBeenCalledWith(expect.any(URL), {
        redirect: "error",
        signal: expect.any(AbortSignal),
      });
      fetchMock.mockResolvedValueOnce(
        new Response(Buffer.concat([data, data])),
      );
      await expect(readStudioImage(file)).resolves.toBeUndefined();
    } finally {
      fetchMock.mockRestore();
    }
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
      isAnySelectMenu: () => false,
      isButton: () => true,
    } as never;
    await panel.handle(
      select,
      guild,
      session,
      "en",
      () => true,
      "ann-preview",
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
      { isAnySelectMenu: () => false, isButton: () => true } as never,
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
            isChannelSelectMenu: () => false,
            isRoleSelectMenu: () => false,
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

      const click = (action: string, input = {}) =>
        handle(action, { isButton: () => true, ...input });
      expect(await sections()).toContainEqual(
        expect.objectContaining({
          custom_id: expect.stringContaining(":ann-go-embed:"),
          label: announcementCopy(language, "embed"),
        }),
      );
      await click("ann-go-send");
      expect((await render()).embeds[0]?.toJSON().description).toBe(
        announcementCopy(language, "noChannels"),
      );
      expect(await sections()).toContainEqual(
        expect.objectContaining({
          custom_id: expect.stringContaining(":ann-settings:"),
        }),
      );
      await expect(click("ann-preview")).rejects.toThrow("chooseDestination");
      await click("ann-settings");
      await click("ann-channels");
      await select("ann-settings-channel", channelId, {
        isChannelSelectMenu: () => true,
      });
      await click("ann-save-channels");
      await click("ann-roles");
      await select("ann-role", staffRoleId, {
        isRoleSelectMenu: () => true,
        roles: new Collection(),
      });
      await select("ann-capability", "announcement.embed");
      await click("ann-allow");
      expect(
        await service.staffPermissions(guild, ownerId, staffRoleId),
      ).toContainEqual(
        expect.objectContaining({
          capability: "announcement.embed",
          allowed: true,
        }),
      );
      await click("ann-deny");
      expect(
        await service.staffPermissions(guild, ownerId, staffRoleId),
      ).toContainEqual(
        expect.objectContaining({
          capability: "announcement.embed",
          allowed: false,
        }),
      );
      await expect(
        service.setStaffPermission(
          guild,
          outsider,
          staffRoleId,
          "announcement.embed",
          true,
        ),
      ).rejects.toThrow("denied");
      expect((await render()).components.length).toBeLessThanOrEqual(5);
      const showModal = vi.fn(
        async (modal: { toJSON: () => { components: unknown[] } }) => {
          expect(modal.toJSON().components.length).toBeGreaterThan(0);
          expect(modal.toJSON().components.length).toBeLessThanOrEqual(5);
        },
      );
      for (const [index, section] of ["send", "embed"].entries()) {
        await click("ann-go-" + section);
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
        await click("ann-open-" + form, { showModal });
        await submit(form, {
          content: plain.content,
          title: "Finals",
        });
        if (section === "embed") {
          await click("ann-editor-colors");
          await select("ann-color", "gold");
          await click("ann-editor-back");
        }
        await click("ann-preview");
        expect((await render()).components.length).toBeLessThanOrEqual(5);
        if (section === "embed")
          expect((await render()).embeds[0]?.toJSON()).toMatchObject({
            title: "Finals",
            color: Number.parseInt(presets.gold!, 16),
          });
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
      expect(showModal).toHaveBeenCalledTimes(2);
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

  it("routes the owner's real panel IDs through the Studio and acknowledges a modal before database reads", async () => {
    const { guild } = fixture();
    await service.setChannels(guild, ownerId, [channelId]);
    const logger = createLogger("silent");
    const logging = createLogging(store, logger);
    const setLanguage = vi.fn();
    const status = () => ({ gateway: true, database: true });
    const getLanguage = vi.fn(async () => "az");
    const panel = createManagerPanel(
      store,
      createManagement(store, logger),
      logging,
      createEntrance(store, logging, logger, false, guildId),
      status,
      setLanguage,
      logger,
    );
    const router = createInteractionRouter({
      panel,
      guildId,
      status,
      getLanguage,
      setLanguage,
      logger,
    });
    const reply = vi.fn();
    const followUp = vi.fn();
    const showModal = vi.fn();
    const edits: Array<{
      components: Array<{
        toJSON(): { components: Array<{ custom_id?: string }> };
      }>;
    }> = [];
    const dispatch = async (
      kind: "command" | "button" | "select" | "modal",
      id = "",
      value = "",
      userId = ownerId,
    ) => {
      const interaction = {
        guild,
        guildId,
        id: randomUUID(),
        user: { id: userId },
        locale: "en-US",
        memberPermissions: new PermissionsBitField(),
        commandName: "manager",
        customId: id,
        values: [value],
        fields: { getTextInputValue: () => "Test message" },
        deferred: false,
        replied: false,
        isChatInputCommand: () => kind === "command",
        isButton: () => kind === "button",
        isMessageComponent: () => kind === "button" || kind === "select",
        isAnySelectMenu: () => kind === "select",
        isStringSelectMenu: () => kind === "select",
        isUserSelectMenu: () => false,
        isRoleSelectMenu: () => false,
        isChannelSelectMenu: () => false,
        isModalSubmit: () => kind === "modal",
        isFromMessage: () => true,
        async deferUpdate() {
          this.deferred = true;
        },
        async deferReply() {
          this.deferred = true;
        },
        async editReply(payload: (typeof edits)[number]) {
          edits.push(payload);
        },
        reply,
        followUp,
        showModal,
      };
      await router(interaction as unknown as Interaction);
      return interaction;
    };
    const idFor = (action: string) => {
      const id = edits
        .at(-1)
        ?.components.flatMap((row) => row.toJSON().components)
        .find((item) => item.custom_id?.split(":")[2] === action)?.custom_id;
      expect(id).toBeDefined();
      return id!;
    };
    await dispatch("command");
    await dispatch("select", idFor("navigate"), "announcements");
    const create = idFor("ann-go-send");
    await dispatch("button", create);
    await dispatch("select", idFor("ann-channel"), channelId);
    await dispatch("button", create);
    expect(followUp).toHaveBeenCalledWith(
      expect.objectContaining({ flags: MessageFlags.Ephemeral }),
    );
    const write = idFor("ann-open-content");
    const policies = vi.spyOn(store, "policies");
    try {
      getLanguage.mockClear();
      await dispatch("button", write, "", outsider);
      expect(showModal).not.toHaveBeenCalled();
      const button = await dispatch("button", write);
      expect(button.deferred).toBe(false);
      expect(getLanguage).not.toHaveBeenCalled();
      expect(policies).not.toHaveBeenCalled();
      const modal = showModal.mock.calls[0]?.[0].toJSON();
      expect(modal.title).toBe(announcementCopy("az", "content"));
      const submitted = await dispatch("modal", modal.custom_id);
      expect(submitted.deferred).toBe(true);
      expect(policies).toHaveBeenCalled();
      const updatedViewCount = edits.length;
      await dispatch("modal", modal.custom_id);
      expect(edits).toHaveLength(updatedViewCount);
      const preview = idFor("ann-preview");
      policies.mockRejectedValueOnce(new Error("Temporary database outage"));
      await dispatch("button", preview);
      expect(followUp).toHaveBeenLastCalledWith({
        content: announcementCopy("az", "requestFailed"),
        flags: MessageFlags.Ephemeral,
      });
      expect(edits).toHaveLength(updatedViewCount);
      await dispatch("button", preview);
      expect(idFor("ann-confirm")).toBeTruthy();
    } finally {
      policies.mockRestore();
    }
  });
});
