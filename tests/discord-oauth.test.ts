import { createServer } from "node:http";
import { once } from "node:events";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createHealthApp } from "../src/health.js";
import {
  createDiscordOAuth,
  discordCallbackPath,
  validDiscordCallback,
} from "../src/verification/discord-oauth.js";

const guild = "100000000000000001";
const user = "100000000000000002";
const otherUser = "100000000000000003";
const client = "100000000000000004";
const redirect = "http://127.0.0.1:3000" + discordCallbackPath;

describe("Discord identity callback", () => {
  let stop: (() => Promise<void>) | undefined;
  afterEach(async () => {
    await stop?.();
    stop = undefined;
  });

  async function setup(identity = user) {
    let time = 0;
    const transport = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        Response.json({ access_token: "fixture", token_type: "Bearer" }),
      )
      .mockResolvedValueOnce(Response.json({ id: identity }));
    const oauth = createDiscordOAuth(
      client,
      guild,
      redirect,
      transport,
      () => time,
    );
    const app = createHealthApp(
      () => ({ gateway: true, database: true }),
      () => true,
    );
    app.get(discordCallbackPath, oauth.callback);
    const server = createServer(app).listen(0, "127.0.0.1");
    await once(server, "listening");
    stop = () =>
      new Promise((resolve, reject) =>
        server.close((error) => (error ? reject(error) : resolve())),
      );
    const address = server.address();
    if (!address || typeof address === "string")
      throw new Error("Missing fixture address");
    const closeAuthorization = vi.fn().mockResolvedValue(undefined);
    const url = new URL(oauth.begin(guild, user, closeAuthorization)!);
    const result = new URLSearchParams({
      state: url.searchParams.get("state")!,
      code: "fixture-code",
      iss: "https://discord.com",
    });
    const callback = (params = result) =>
      fetch(
        "http://127.0.0.1:" + address.port + discordCallbackPath + "?" + params,
      );
    return {
      url,
      result,
      callback,
      transport,
      closeAuthorization,
      expire: () => {
        time = 5 * 60_000;
      },
    };
  }

  it("exchanges using identify and S256, confirms the initiating account, and consumes state once", async () => {
    const { url, callback, transport, closeAuthorization } = await setup();
    expect(url.searchParams.get("scope")).toBe("identify");
    expect(url.searchParams.get("code_challenge_method")).toBe("S256");
    const response = await callback();
    expect(response.status).toBe(200);
    expect(await response.text()).toContain(
      "Game-account verification is still pending.",
    );
    const body = transport.mock.calls[0]?.[1]?.body as URLSearchParams;
    expect(body.has("code_verifier")).toBe(true);
    expect(body.has("client_secret")).toBe(false);
    expect((await callback()).status).toBe(400);
    expect(transport).toHaveBeenCalledTimes(2);
    expect(closeAuthorization).toHaveBeenCalledTimes(1);
  });

  it("rejects a different Discord identity", async () => {
    expect((await (await setup(otherUser)).callback()).status).toBe(403);
  });

  it("rejects expired state before any exchange", async () => {
    const { expire, callback, transport } = await setup();
    expire();
    expect((await callback()).status).toBe(400);
    expect(transport).not.toHaveBeenCalled();
  });

  it("rejects an unexpected authorization issuer", async () => {
    const { result, callback, transport } = await setup();
    result.set("iss", "https://example.test");
    expect((await callback(result)).status).toBe(400);
    expect(transport).not.toHaveBeenCalled();
  });

  it("accepts HTTPS or loopback HTTP callback URLs and forbids query parameters", () => {
    expect(validDiscordCallback(redirect)).toBe(true);
    expect(
      validDiscordCallback("http://example.test" + discordCallbackPath),
    ).toBe(false);
    expect(validDiscordCallback(redirect + "?foo=1")).toBe(false);
  });
});
