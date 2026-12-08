import { createHash, randomBytes } from "node:crypto";
import type { RequestHandler } from "express";
import { isLoopbackHost } from "../db/pool.js";
import { snowflakePattern } from "../management/discord.js";

export const discordCallbackPath = "/verification/discord/callback";
export const discordOAuthLifetimeMs = 5 * 60_000;
const officialSite = "https://esports.playprimetanki.com/";
const hash = (value: string) =>
  createHash("sha256").update(value).digest("base64url");

export function discordAuthorizationUrl(
  clientId: string,
  redirectUri: string,
  state: string,
  verifier: string,
) {
  const url = new URL("https://discord.com/oauth2/authorize");
  url.search = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: "code",
    scope: "identify",
    state,
    code_challenge: hash(verifier),
    code_challenge_method: "S256",
    prompt: "consent",
  }).toString();
  return url.toString();
}

export async function exchangeDiscordIdentity(
  clientId: string,
  redirectUri: string,
  code: string,
  verifier: string,
  request: typeof fetch = fetch,
  clientSecret?: string,
) {
  const token = await request("https://discord.com/api/v10/oauth2/token", {
    method: "POST",
    redirect: "error",
    signal: AbortSignal.timeout(10_000),
    body: new URLSearchParams({
      client_id: clientId,
      grant_type: "authorization_code",
      code,
      redirect_uri: redirectUri,
      code_verifier: verifier,
      ...(clientSecret ? { client_secret: clientSecret } : {}),
    }),
  });
  if (!token.ok) return;
  const { access_token, token_type } = await token.json();
  if (
    typeof access_token !== "string" ||
    typeof token_type !== "string" ||
    token_type.toLowerCase() !== "bearer"
  )
    return;
  const identity = await request("https://discord.com/api/v10/users/@me", {
    redirect: "error",
    signal: AbortSignal.timeout(10_000),
    headers: { Authorization: "Bearer " + access_token },
  });
  if (!identity.ok) return;
  const { id } = await identity.json();
  if (typeof id === "string" && snowflakePattern.test(id)) return id;
}

export function validDiscordCallback(value: string) {
  try {
    const url = new URL(value);
    return (
      (url.protocol === "https:" ||
        (url.protocol === "http:" && isLoopbackHost(url.hostname))) &&
      !url.username &&
      !url.password &&
      !url.search &&
      !url.hash &&
      url.pathname === discordCallbackPath
    );
  } catch {
    return false;
  }
}

const messages = {
  success: [
    "Discord identity confirmed",
    "Личность Discord подтверждена",
    "Game-account verification is still pending.",
    "Проверка игрового аккаунта пока недоступна.",
  ],
  expired: [
    "Link expired or already used",
    "Ссылка истекла или уже использована",
    "Return to Discord and request a new link.",
    "Вернитесь в Discord и запросите новую ссылку.",
  ],
  mismatch: [
    "Different Discord account",
    "Другой аккаунт Discord",
    "Request a new link and sign in with the account that clicked the button.",
    "Запросите новую ссылку и войдите в аккаунт, с которого нажали кнопку.",
  ],
  failed: [
    "Authorization incomplete",
    "Авторизация не завершена",
    "Return to Discord and try again.",
    "Вернитесь в Discord и попробуйте снова.",
  ],
} as const;

export function createDiscordOAuth(
  clientId: string,
  guildId: string,
  redirectUri: string,
  request: typeof fetch = fetch,
  now = Date.now,
) {
  if (!validDiscordCallback(redirectUri))
    throw new Error("Invalid Discord callback URL");
  // Single-process test sessions expire on restart. No game proof is stored here.
  const sessions = new Map<
    string,
    {
      userId: string;
      verifier: string;
      expires: number;
      onClose?: (() => Promise<unknown>) | undefined;
    }
  >();
  const byUser = new Map<string, string>();

  function remove(key: string) {
    const session = sessions.get(key);
    if (session) byUser.delete(session.userId);
    sessions.delete(key);
    if (session?.onClose)
      void Promise.resolve()
        .then(session.onClose)
        .catch(() => {});
    return session;
  }

  const callback: RequestHandler = async ({ query }, res) => {
    res.set({
      "Cache-Control": "no-store",
      "Referrer-Policy": "no-referrer",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy":
        "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'",
    });
    function show(status: number, outcome: keyof typeof messages) {
      const [title, russianTitle, detail, russianDetail] = messages[outcome];
      res.status(status).type("html").send(`<!doctype html><html lang="en">
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title} | Prime Tanki eSports</title>
<style>body{margin:0;background:#101820;color:#f2f5f7;font:16px/1.6 system-ui;padding:clamp(20px,6vw,80px)}main{max-width:600px;margin:8vh auto;padding:32px;background:#1c2833;border-top:4px solid #45a881;border-radius:12px}h1{line-height:1.15}a{color:#85e4bc}hr{border:0;border-top:1px solid #465663}</style>
<main><p>Prime Tanki eSports</p><h1>${title}</h1><p>${detail}</p>
<hr><section lang="ru"><h2>${russianTitle}</h2><p>${russianDetail}</p></section>
<a href="${officialSite}">Official eSports website</a></main></html>`);
    }
    const { state, code, iss, error } = query;
    const session =
      typeof state === "string" && /^[\w-]{43}$/.test(state)
        ? remove(hash(state))
        : undefined;
    if (!session || session.expires <= now()) return show(400, "expired");
    if (
      error ||
      iss !== "https://discord.com" ||
      typeof code !== "string" ||
      !code ||
      code.length > 1024
    )
      return show(400, "failed");
    try {
      const id = await exchangeDiscordIdentity(
        clientId,
        redirectUri,
        code,
        session.verifier,
        request,
      );
      if (!id) return show(502, "failed");
      if (id !== session.userId) return show(403, "mismatch");
      show(200, "success");
    } catch {
      show(502, "failed");
    }
  };

  return {
    callback,
    begin(
      requestGuildId: string,
      userId: string,
      onClose?: () => Promise<unknown>,
    ) {
      if (requestGuildId !== guildId || !snowflakePattern.test(userId)) return;
      for (const [key, session] of sessions)
        if (session.expires <= now()) remove(key);
      const previous = byUser.get(userId);
      if (previous) remove(previous);
      if (sessions.size >= 1000) return;
      const state = randomBytes(32).toString("base64url");
      const verifier = randomBytes(32).toString("base64url");
      const key = hash(state);
      sessions.set(key, {
        userId,
        verifier,
        expires: now() + discordOAuthLifetimeMs,
        onClose,
      });
      byUser.set(userId, key);
      return discordAuthorizationUrl(clientId, redirectUri, state, verifier);
    },
  };
}
