import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { Router, type Request } from "express";
import type { Guild } from "discord.js";
import { z } from "zod";
import { member } from "./discord.js";
import { webAccessContext } from "./web-access-context.js";
import {
  platformAccess,
  protectedConfig,
  type createPlatformDirectory,
} from "./platform-access.js";
import type { ManagementStore } from "./store.js";
import type { createWebAuthStore } from "./web-auth-store.js";
import { isLoopbackHost } from "../db/pool.js";
import {
  discordAuthorizationUrl,
  exchangeDiscordIdentity,
} from "../verification/discord-oauth.js";

export const webPath = "/api/v1/management";
const callbackPath = webPath + "/auth/callback";
const random = () => randomBytes(32).toString("base64url");
const digest = (value: string) =>
  createHash("sha256").update(value).digest("hex");
const equal = (a: string, b: string) =>
  timingSafeEqual(Buffer.from(digest(a)), Buffer.from(digest(b)));
const token = /^[\w-]{43}$/;

export function webConfig(env: NodeJS.ProcessEnv) {
  if (!env.MANAGEMENT_WEB_ORIGIN) return;
  const identities = protectedConfig(env);
  const input = z
    .object({
      MANAGEMENT_WEB_ORIGIN: z.string().url(),
      MANAGEMENT_PROXY_SECRET: z.string().regex(/^[\w-]{43,128}$/),
      MANAGEMENT_DISCORD_CLIENT_SECRET: z.string().min(1).max(512),
    })
    .safeParse(env);
  if (!input.success || !identities)
    throw new Error("Invalid management web identity configuration");
  const url = new URL(input.data.MANAGEMENT_WEB_ORIGIN);
  const secure = url.protocol === "https:";
  if (
    input.data.MANAGEMENT_WEB_ORIGIN !== url.origin ||
    (!secure && !(url.protocol === "http:" && isLoopbackHost(url.hostname)))
  )
    throw new Error(
      "Management web origin must be an HTTPS origin or HTTP loopback",
    );
  return {
    origin: url.origin,
    secure,
    proxySecret: input.data.MANAGEMENT_PROXY_SECRET,
    clientSecret: input.data.MANAGEMENT_DISCORD_CLIENT_SECRET,
    ...identities,
  };
}

export function isPortalExclusive(capability: string) {
  return capability === "roles.write" || capability === "channels.manage";
}

function cookie(req: Request, name: string) {
  const values = req.headers.cookie
    ?.split(";")
    .map((item) => item.trim())
    .filter((item) => item.startsWith(name + "="));
  const value =
    values?.length === 1 ? values[0]?.slice(name.length + 1) : undefined;
  return value && token.test(value) ? value : "";
}

function expiring<T>() {
  const entries = new Map<string, { value: T; expires: number }>();
  return {
    get(key: string) {
      const entry = entries.get(key);
      if (!entry || entry.expires <= Date.now()) {
        entries.delete(key);
        return;
      }
      return entry.value;
    },
    remove: (key: string) => entries.delete(key),
    add(key: string, value: T, lifetime: number, limit: number) {
      if (entries.size >= limit) {
        for (const [id, entry] of entries)
          if (entry.expires <= Date.now()) entries.delete(id);
      }
      if (entries.size >= limit) return false;
      entries.set(key, { value, expires: Date.now() + lifetime });
      return true;
    },
  };
}

export function webAuth(
  config: NonNullable<ReturnType<typeof webConfig>>,
  clientId: string,
  getGuild: () => Guild | undefined,
  _store: ManagementStore,
  request: typeof fetch = fetch,
  durable?: ReturnType<typeof createWebAuthStore>,
  directory?: ReturnType<typeof createPlatformDirectory>,
  recordSecurity?: (
    event:
      | "proxyDenied"
      | "loginDenied"
      | "csrfDenied"
      | "sessionRevoked"
      | "rateLimited",
  ) => void,
) {
  const router = Router();
  const sessions =
    durable?.sessions ?? expiring<{ id: string; csrf: string }>();
  const transient = expiring<{ verifier: string; binding: string }>();
  const challenges = durable?.challenges ?? {
    add: transient.add,
    consume(key: string, binding: string) {
      const pending = transient.get(key);
      if (!pending || !equal(pending.binding, binding)) return;
      transient.remove(key);
      return pending;
    },
  };
  const attempts = expiring<{ count: number }>();
  const requests = expiring<{ count: number }>();
  const sessionName = config.secure
    ? "__Host-prime-session"
    : "prime-local-session";
  const loginName = config.secure ? "__Host-prime-login" : "prime-local-login";
  const options = {
    httpOnly: true,
    secure: config.secure,
    sameSite: "lax",
    path: "/",
  } as const;
  const redirect = config.origin + callbackPath;
  const loginLifetime = 5 * 60_000;
  const sessionLifetime = 8 * 60 * 60_000;
  const keyFor = (value: string) =>
    digest(
      config.origin + "\n" + clientId + "\n" + config.guildId + "\n" + value,
    );

  function allow(
    bucket: ReturnType<typeof expiring<{ count: number }>>,
    id: string,
    max: number,
  ) {
    const entry = bucket.get(id);
    if (entry) return ++entry.count <= max;
    return bucket.add(id, { count: 1 }, 60_000, 5000);
  }

  async function identity(id: string) {
    const guild = getGuild();
    if (!guild)
      return { ok: false, error: "unavailable", status: 503 } as const;
    if (guild.id !== config.guildId)
      return { ok: false, error: "forbidden", status: 403 } as const;
    const actor = await member(guild, id);
    if (!actor || actor.user.bot)
      return { ok: false, error: "forbidden", status: 403 } as const;
    const access = directory
      ? await directory.access(config, guild.id, id, "web")
      : platformAccess(config, guild.id, id, undefined, [], "web");
    if (!access.ok) return { ...access, status: 403 } as const;
    return { ...access, guild, actor };
  }

  router.use((req, res, next) => {
    res.set({
      "Cache-Control": "no-store",
      "Referrer-Policy": "no-referrer",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'; frame-ancestors 'none'",
    });
    if (!equal(req.get("x-prime-proxy") ?? "", config.proxySecret)) {
      recordSecurity?.("proxyDenied");
      res.status(403).json({ error: "forbidden" });
      return;
    }
    next();
  });
  router.get("/auth/login", async (req, res) => {
    const ip = req.get("x-prime-client")?.slice(0, 64) || "local";
    const state = random();
    const binding = random();
    const verifier = random();
    if (
      !allow(attempts, ip, 10) ||
      !(await challenges.add(
        keyFor(state),
        { verifier, binding: digest(binding) },
        loginLifetime,
        1000,
      ))
    ) {
      recordSecurity?.("rateLimited");
      res.status(429).json({ error: "throttled" });
      return;
    }
    res.cookie(loginName, binding, { ...options, maxAge: loginLifetime });
    res.redirect(
      303,
      discordAuthorizationUrl(clientId, redirect, state, verifier),
    );
  });
  router.get("/auth/callback", async (req, res) => {
    const { code, state, iss, error } = req.query;
    const key =
      typeof state === "string" && token.test(state) ? keyFor(state) : "";
    const binding = cookie(req, loginName);
    const pending =
      key && binding
        ? await challenges.consume(key, digest(binding))
        : undefined;
    if (!pending) {
      res.redirect(303, config.origin + "/?login=failed");
      return;
    }
    res.clearCookie(loginName, options);
    if (
      error ||
      (iss !== undefined && iss !== "https://discord.com") ||
      typeof code !== "string" ||
      !code ||
      code.length > 1024
    ) {
      res.redirect(303, config.origin + "/?login=failed");
      return;
    }
    const id = await exchangeDiscordIdentity(
      clientId,
      redirect,
      code,
      pending.verifier,
      request,
      config.clientSecret,
    );
    const access = id && (await identity(id));
    if (!access || !access.ok) {
      recordSecurity?.("loginDenied");
      res.redirect(
        303,
        config.origin +
          "/?login=" +
          (access && !access.ok ? access.error : "failed"),
      );
      return;
    }
    if (access.identity === "staff")
      await directory?.login(access.guild.id, access.actor.id);
    const session = random();
    const previous = cookie(req, sessionName);
    if (previous) await sessions.remove(keyFor(previous));
    if (
      !(await sessions.add(
        keyFor(session),
        { id, csrf: random() },
        sessionLifetime,
        2000,
      ))
    ) {
      res.status(503).json({ error: "unavailable" });
      return;
    }
    res.cookie(sessionName, session, { ...options, maxAge: sessionLifetime });
    res.redirect(303, config.origin + "/");
  });
  router.use(async (req, res, next) => {
    const presented = cookie(req, sessionName);
    const key = presented ? keyFor(presented) : "";
    const session = await sessions.get(key);
    if (!session) {
      res.status(401).json({ error: "signedOut" });
      return;
    }
    if (req.method !== "GET" && req.method !== "HEAD") {
      if (
        req.get("origin") !== config.origin ||
        !equal(req.get("x-prime-csrf") ?? "", session.csrf)
      ) {
        recordSecurity?.("csrfDenied");
        res.status(403).json({ error: "forbidden" });
        return;
      }
    }
    if (req.method === "POST" && req.path === "/auth/logout") {
      await sessions.remove(key);
      res.clearCookie(sessionName, options).sendStatus(204);
      return;
    }
    if (!allow(requests, session.id, 60)) {
      recordSecurity?.("rateLimited");
      res.status(429).json({ error: "throttled" });
      return;
    }
    const access = await identity(session.id);
    if (!access.ok) {
      if (access.status === 403) {
        await sessions.remove(key);
        recordSecurity?.("sessionRevoked");
      }
      res.status(access.status).json({ error: access.error });
      return;
    }
    res.locals.access = access;
    res.locals.csrf = session.csrf;
    webAccessContext.run(
      {
        guildId: access.guild.id,
        actorId: access.actor.id,
        decisions: access.decisions,
      },
      next,
    );
  });
  return router;
}
