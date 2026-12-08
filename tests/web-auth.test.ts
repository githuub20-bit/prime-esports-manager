import { createServer } from "node:http";
import { fileURLToPath } from "node:url";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import express from "express";
import pino from "pino";
import {
  PermissionsBitField,
  PermissionFlagsBits as P,
  type Guild,
} from "discord.js";
import { afterEach, expect, test, vi } from "vitest";
import { webAuth, webConfig } from "../src/management/web-auth.js";
import { createWebManagement } from "../src/management/web.js";
import type { ManagementStore } from "../src/management/store.js";
import {
  createPlatformDirectory,
  platformAccess,
} from "../src/management/platform-access.js";
import { guildSettings } from "../src/db/management.js";
import { platformStaff } from "../src/db/web-auth.js";

const actorId = "123456789012345678";
const guildId = "123456789012345683";
const developerId = "123456789012345684";
const origin = "https://example.test";
const proxySecret = "a".repeat(43);
const close: (() => Promise<void>)[] = [];
afterEach(async () => {
  await Promise.all(close.splice(0).map((stop) => stop()));
});

async function setup(
  ownerId?: string,
  administrator = false,
  productionRoutes = false,
  asDeveloper = false,
) {
  const config = webConfig({
    MANAGEMENT_WEB_ORIGIN: origin,
    MANAGEMENT_PROXY_SECRET: proxySecret,
    MANAGEMENT_DISCORD_CLIENT_SECRET: "test-fixture",
    MANAGEMENT_OWNER_DISCORD_ID: ownerId ?? "123456789012345679",
    PLATFORM_OWNER_DISCORD_ID: asDeveloper ? actorId : developerId,
    MANAGED_GUILD_ID: guildId,
  })!;
  const actor = {
    id: actorId,
    user: { username: "fixture", bot: false },
    displayName: "Fixture",
    displayAvatarURL: () => "",
    roles: {
      cache: new Map([["staff", {}]]),
      highest: { comparePositionTo: () => 1, position: 10 },
    },
    permissions: new PermissionsBitField(administrator ? P.Administrator : 0n),
  };
  const fetchMember = vi.fn(async ({ user }: { user: string }) => ({
    ...actor,
    id: user,
  }));
  const fetchRole = vi.fn();
  const guild = {
    id: guildId,
    ownerId: "owner",
    members: { fetch: fetchMember },
    roles: { fetch: fetchRole },
    client: { user: { id: "123456789012345680" } },
  } as unknown as Guild;
  const policies = vi.fn().mockResolvedValue({
    staff: [{ roleId: "staff", capability: "audit.read", allowed: true }],
    roles: [],
  });
  fetchRole.mockResolvedValue({
    id: "123456789012345681",
    guild,
    managed: true,
    permissions: new PermissionsBitField(),
  });
  const pg = productionRoutes ? new PGlite() : undefined;
  const db = pg ? drizzle(pg) : undefined;
  if (pg && db) {
    close.push(() => pg.close());
    await migrate(db, {
      migrationsFolder: fileURLToPath(new URL("../drizzle", import.meta.url)),
    });
    await db.insert(guildSettings).values({ guildId });
    await db.insert(platformStaff).values({
      guildId,
      userId: actorId,
      invitedBy: config.ownerId,
      web: true,
    });
  }
  const store = {
    policies,
    db,
    initialize: async () => {},
  } as unknown as ManagementStore;
  const oauth = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(
      Response.json({ access_token: "fixture", token_type: "Bearer" }),
    )
    .mockResolvedValueOnce(Response.json({ id: actorId }));
  const app = express();
  const individual = vi
    .fn<() => Promise<{ capability: string; allowed: boolean }[]>>()
    .mockResolvedValue([{ capability: "audit.read", allowed: true }]);
  const account = vi.fn().mockReturnValue({
    title: "Staff",
    status: "active",
    web: true,
    bot: false,
    expiresAt: null,
  });
  if (productionRoutes) {
    type Options = Parameters<typeof createWebManagement>[0];
    app.use(
      createWebManagement({
        config,
        applicationId: "app",
        guild: () => guild,
        storage: {
          management: store,
          getLanguage: async () => "en",
        } as unknown as Options["storage"],
        automatic: {} as Options["automatic"],
        management: {} as Options["management"],
        announcements: {} as Options["announcements"],
        status: () => ({ gateway: true, database: true }),
        request: oauth,
        logger: pino({ enabled: false }),
      }),
    );
  } else {
    app.use(
      webAuth(config, "app", () => guild, store, oauth, undefined, {
        access: async (settings, guild, id, surface) =>
          platformAccess(
            settings,
            guild,
            id,
            account(),
            await individual(),
            surface,
          ),
        login: async () => {},
      }),
    );
    app.get("/session", (_req, res) =>
      res.json({ csrf: res.locals.csrf, grants: res.locals.access.grants }),
    );
    app.post("/mutate", (_req, res) => res.sendStatus(204));
  }
  const server = createServer(app);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  close.push(() => new Promise((resolve) => server.close(() => resolve())));
  const address = server.address();
  if (!address || typeof address === "string")
    throw new Error("HTTP fixture failed");
  const call = (route: string, init: RequestInit = {}, viaProxy = true) => {
    const headers = new Headers(init.headers);
    if (viaProxy) headers.set("x-prime-proxy", proxySecret);
    return fetch("http://127.0.0.1:" + address.port + route, {
      ...init,
      headers,
      redirect: "manual",
    });
  };
  const login = await call("/auth/login");
  const loginCookie = login.headers.getSetCookie()[0]!;
  const state = new URL(login.headers.get("location")!).searchParams.get(
    "state",
  );
  const callback = "/auth/callback?code=example&state=" + state;
  return {
    call,
    callback,
    loginCookie,
    oauth,
    policies,
    fetchMember,
    individual,
    account,
    db,
    config,
  };
}

const cookieValue = (value: string) => value.split(";")[0]!;

test.each([false, true])(
  "protects production studio mutation endpoints (portal owner: %s)",
  async (owner) => {
    const { call, callback, loginCookie } = await setup(
      owner ? actorId : undefined,
      true,
      true,
    );
    const login = await call(callback, {
      headers: { cookie: cookieValue(loginCookie) },
    });
    const cookie = cookieValue(login.headers.getSetCookie().at(-1)!);
    const session = await call("/session", { headers: { cookie } });
    const { csrf, portalOwner } = await session.json();
    expect(portalOwner).toBe(owner);
    const options = {
      method: "POST",
      headers: {
        cookie,
        origin,
        "x-prime-csrf": csrf,
        "content-type": "application/json",
      },
      body: "{}",
    };
    for (const path of [
      "/role",
      "/channel",
      "/staff-account",
      "/staff-roles",
      "/staff-member-policy",
    ]) {
      expect((await call(path, options, false)).status).toBe(403);
      expect((await call(path, options)).status).toBe(owner ? 400 : 403);
    }
    if (owner) {
      expect(
        (
          await call("/role", {
            ...options,
            body: JSON.stringify({
              id: "12345678-1234-4234-8234-123456789012",
              action: "delete",
              target: "123456789012345681",
              confirmed: true,
              reason: "Fixture managed role",
            }),
          })
        ).status,
      ).toBe(403);
    }
    expect((await call("/developer", { headers: { cookie } })).status).toBe(
      403,
    );
  },
  45_000,
);

test("isolates the Developer Console and defaults developer server management to read-only", async () => {
  const { call, callback, loginCookie } = await setup(
    undefined,
    true,
    true,
    true,
  );
  const login = await call(callback, {
    headers: { cookie: cookieValue(loginCookie) },
  });
  const cookie = cookieValue(login.headers.getSetCookie().at(-1)!);
  const session = await (
    await call("/session", { headers: { cookie } })
  ).json();
  expect(session).toMatchObject({ identity: "developer", portalOwner: false });
  expect((await call("/developer", { headers: { cookie } })).status).toBe(200);
  expect(
    (
      await call("/channel", {
        method: "POST",
        headers: { cookie, origin, "x-prime-csrf": session.csrf },
      })
    ).status,
  ).toBe(403);
  expect(
    (await call("/staff-account?id=" + actorId, { headers: { cookie } }))
      .status,
  ).toBe(403);
}, 45_000);

test("creates a guild-scoped internal role and explicitly invites a member through the owner API", async () => {
  const { call, callback, loginCookie, db, config } = await setup(
    actorId,
    true,
    true,
  );
  const login = await call(callback, {
    headers: { cookie: cookieValue(loginCookie) },
  });
  const cookie = cookieValue(login.headers.getSetCookie().at(-1)!);
  const { csrf } = await (
    await call("/session", { headers: { cookie } })
  ).json();
  const post = (path: string, body: object) =>
    call(path, {
      method: "POST",
      headers: {
        cookie,
        origin,
        "x-prime-csrf": csrf,
        "content-type": "application/json",
      },
      body: JSON.stringify({ ...body, confirmed: true }),
    });
  const target = "123456789012345690";
  expect(
    (
      await post("/staff-roles", {
        action: "save",
        name: "Referee",
        description: "",
        color: "#a99bff",
        grants: ["moderation.read"],
      })
    ).status,
  ).toBe(204);
  const { items } = await (
    await call("/staff-roles", { headers: { cookie } })
  ).json();
  const entry = {
    title: "Staff",
    roleId: items[0].id,
    status: "invited",
    web: true,
    bot: false,
    expiresAt: null,
    note: "",
  };
  expect(
    (await post("/staff-account", { ...entry, id: config.developerId })).status,
  ).toBe(403);
  expect((await post("/staff-account", { ...entry, id: target })).status).toBe(
    204,
  );
  const directory = createPlatformDirectory(
    db as unknown as ManagementStore["db"],
  );
  expect(await directory.access(config, guildId, target, "web")).toMatchObject({
    ok: true,
    title: "Referee",
    grants: ["moderation.read"],
  });
  expect(await directory.access(config, guildId, target, "bot")).toMatchObject({
    ok: false,
  });
  expect(
    (await post("/staff-roles", { action: "delete", id: items[0].id })).status,
  ).toBe(409);
  expect(
    (await post("/staff-account", { ...entry, id: target, status: "revoked" }))
      .status,
  ).toBe(204);
  expect(await directory.access(config, guildId, target, "web")).toMatchObject({
    ok: false,
  });
}, 45_000);

test("denies uninvited Discord administrators and cross-guild access", async () => {
  const { call, callback, loginCookie, account } = await setup(undefined, true);
  account.mockReturnValue(undefined);
  const response = await call(callback, {
    headers: { cookie: cookieValue(loginCookie) },
  });
  expect(response.headers.get("location")).toBe(origin + "/?login=forbidden");
  expect(
    response.headers
      .getSetCookie()
      .every((cookie) => !cookie.startsWith("__Host-prime-session=")),
  ).toBe(true);
  expect(
    platformAccess(
      { guildId, ownerId: actorId },
      "other",
      actorId,
      undefined,
      [],
      "web",
    ).ok,
  ).toBe(false);
});

test("enforces independent access switches, expiry, and deny before role grant", () => {
  const account = {
    title: "Staff",
    status: "active",
    web: true,
    bot: false,
    expiresAt: null,
  };
  const config = { guildId };
  const role = { name: "Referee", grants: ["moderation.read", "roles.write"] };
  const check = (surface: "web" | "bot", staff = account) =>
    platformAccess(
      config,
      guildId,
      actorId,
      staff,
      [{ capability: "moderation.read", allowed: false }],
      surface,
      role,
    );
  expect(check("web")).toMatchObject({
    ok: true,
    grants: [],
    title: "Referee",
  });
  expect(check("bot")).toMatchObject({ ok: false });
  expect(check("web", { ...account, status: "suspended" })).toMatchObject({
    ok: false,
    error: "staffSuspended",
  });
  expect(
    platformAccess(
      config,
      guildId,
      actorId,
      { ...account, expiresAt: new Date(0) },
      [],
      "web",
    ),
  ).toMatchObject({ ok: false, error: "staffExpired" });
});

test.each([
  [undefined, false],
  ["123456789012345679", false],
  [actorId, true],
])(
  "applies portal-only owner identity with an administrator session (%s)",
  async (ownerId, expected) => {
    const { call, callback, loginCookie } = await setup(ownerId, true);
    const login = await call(callback, {
      headers: { cookie: cookieValue(loginCookie) },
    });
    const session = await call("/session", {
      headers: { cookie: cookieValue(login.headers.getSetCookie().at(-1)!) },
    });
    const { grants } = await session.json();
    expect(grants.includes("roles.write")).toBe(expected);
    expect(grants.includes("channels.manage")).toBe(expected);
    expect(grants.includes("moderation.member")).toBe(expected);
  },
);

test("reloads individual grants and revocations for the same session", async () => {
  const { call, callback, loginCookie, individual } = await setup();
  const login = await call(callback, {
    headers: { cookie: cookieValue(loginCookie) },
  });
  const headers = { cookie: cookieValue(login.headers.getSetCookie().at(-1)!) };
  individual.mockResolvedValue([
    { capability: "moderation.member", allowed: true },
    { capability: "channels.manage", allowed: true },
    { capability: "audit.read", allowed: false },
  ]);
  expect((await (await call("/session", { headers })).json()).grants).toEqual([
    "moderation.member",
  ]);
  individual.mockResolvedValue([{ capability: "audit.read", allowed: true }]);
  expect((await (await call("/session", { headers })).json()).grants).toEqual([
    "audit.read",
  ]);
});

test("binds OAuth state to a browser, consumes it once and rejects direct requests", async () => {
  const { call, callback, loginCookie, oauth } = await setup();
  expect((await call("/session", {}, false)).status).toBe(403);
  expect((await call("/session")).status).toBe(401);
  expect((await call(callback)).headers.get("location")).toContain(
    "login=failed",
  );
  expect(oauth).not.toHaveBeenCalled();
  expect(loginCookie).toMatch(
    /__Host-prime-login=.*HttpOnly; Secure; SameSite=Lax/i,
  );
  const headers = { cookie: cookieValue(loginCookie) };
  const response = await call(callback, { headers });
  expect(response.headers.get("location")).toBe(origin + "/");
  expect(
    response.headers
      .getSetCookie()
      .some((value) => value.startsWith("__Host-prime-session=")),
  ).toBe(true);
  expect((await call(callback, { headers })).headers.get("location")).toContain(
    "login=failed",
  );
  expect(oauth).toHaveBeenCalledTimes(2);
  expect(
    (oauth.mock.calls[0]?.[1]?.body as URLSearchParams).get("code_verifier"),
  ).toMatch(/^[\w-]{43}$/);
});

test("enforces origin and CSRF and revokes the session on logout", async () => {
  const { call, callback, loginCookie } = await setup();
  const response = await call(callback, {
    headers: { cookie: cookieValue(loginCookie) },
  });
  const cookie = cookieValue(
    response.headers
      .getSetCookie()
      .find((value) => value.startsWith("__Host-prime-session="))!,
  );
  const session = await (
    await call("/session", { headers: { cookie } })
  ).json();
  expect(
    (await call("/mutate", { method: "POST", headers: { cookie, origin } }))
      .status,
  ).toBe(403);
  expect(
    (
      await call("/mutate", {
        method: "POST",
        headers: {
          cookie,
          origin: "https://foreign.test",
          "x-prime-csrf": session.csrf,
        },
      })
    ).status,
  ).toBe(403);
  const headers = { cookie, origin, "x-prime-csrf": session.csrf };
  expect((await call("/mutate", { method: "POST", headers })).status).toBe(204);
  expect((await call("/auth/logout", { method: "POST", headers })).status).toBe(
    204,
  );
  expect((await call("/session", { headers })).status).toBe(401);
});

test("refreshes staff policy on each request and rejects revocation", async () => {
  const { call, callback, loginCookie, account, fetchMember } = await setup();
  const response = await call(callback, {
    headers: { cookie: cookieValue(loginCookie) },
  });
  const cookie = cookieValue(
    response.headers
      .getSetCookie()
      .find((value) => value.startsWith("__Host-prime-session="))!,
  );
  account.mockReturnValue({ status: "revoked" });
  expect((await call("/session", { headers: { cookie } })).status).toBe(403);
  expect(fetchMember).toHaveBeenCalledWith({ user: actorId, force: true });
  expect((await call("/session", { headers: { cookie } })).status).toBe(401);
});

test("rejects insecure production origins and callback paths in origin configuration", () => {
  const secrets = {
    MANAGEMENT_PROXY_SECRET: proxySecret,
    MANAGEMENT_DISCORD_CLIENT_SECRET: "test-fixture",
    MANAGEMENT_OWNER_DISCORD_ID: actorId,
    PLATFORM_OWNER_DISCORD_ID: developerId,
    MANAGED_GUILD_ID: guildId,
  };
  expect(() =>
    webConfig({ ...secrets, MANAGEMENT_WEB_ORIGIN: "http://example.test" }),
  ).toThrow();
  expect(() =>
    webConfig({ ...secrets, MANAGEMENT_WEB_ORIGIN: origin + "/elsewhere" }),
  ).toThrow();
  expect(
    webConfig({ ...secrets, MANAGEMENT_WEB_ORIGIN: "http://127.0.0.1:3000" })
      ?.secure,
  ).toBe(false);
});
