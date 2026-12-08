import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { createServer } from "node:http";
import process from "node:process";
import { setTimeout } from "node:timers/promises";
import { test } from "node:test";
import { fileURLToPath, URL } from "node:url";
import { languages, translate } from "../app/messages.ts";

const path = "/api/v1/management/";
const secret = "local-proxy-fixture";
const next = fileURLToPath(
  new URL("../node_modules/next/dist/bin/next", import.meta.url),
);

async function open(server) {
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  return server.address().port;
}

test(
  "the local Next.js server forwards login cookies, redirects, and CSRF without exposing the proxy secret",
  { timeout: 55_000 },
  async (context) => {
    const observed = [];
    const backend = createServer(async (request, response) => {
      observed.push({
        url: request.url,
        headers: request.headers,
        method: request.method,
      });
      if (request.url === path + "auth/login") {
        response
          .writeHead(303, {
            location: "https://discord.invalid/oauth2/authorize",
            "set-cookie": [
              "prime-local-login=fixture; Path=/; HttpOnly",
              "prime-local-session=fixture; Path=/; HttpOnly",
            ],
          })
          .end();
      } else {
        for await (const chunk of request) void chunk;
        response.writeHead(204).end();
      }
    });
    const upstream = await open(backend);
    context.after(() => new Promise((resolve) => backend.close(resolve)));
    const reservation = createServer();
    const port = await open(reservation);
    await new Promise((resolve) => reservation.close(resolve));
    const frontend = spawn(
      process.execPath,
      [next, "start", "--hostname", "127.0.0.1", "--port", String(port)],
      {
        cwd: new URL("../", import.meta.url),
        env: {
          ...process.env,
          MANAGEMENT_BACKEND_ORIGIN: "http://127.0.0.1:" + upstream,
          MANAGEMENT_PROXY_SECRET: secret,
        },
        stdio: ["ignore", "pipe", "pipe"],
        windowsHide: true,
      },
    );
    context.after(async () => {
      if (frontend.exitCode !== null || frontend.signalCode !== null) return;
      frontend.kill();
      await once(frontend, "exit");
    });
    let output = "";
    for (const stream of [frontend.stdout, frontend.stderr])
      stream.on("data", (chunk) => {
        output += chunk;
      });
    const origin = "http://127.0.0.1:" + port;
    for (let count = 0; count < 100; count++) {
      const ready = await globalThis
        .fetch(origin, { signal: globalThis.AbortSignal.timeout(1000) })
        .catch(() => null);
      if (ready?.ok) break;
      if (frontend.exitCode !== null || count === 99)
        assert.fail(output || "Next.js did not start");
      await setTimeout(200);
    }
    const login = await globalThis.fetch(origin + path + "auth/login", {
      redirect: "manual",
      headers: { "x-prime-proxy": "browser-supplied" },
    });
    assert.equal(login.status, 303);
    assert.equal(
      login.headers.get("location"),
      "https://discord.invalid/oauth2/authorize",
    );
    assert.equal(login.headers.getSetCookie().length, 2);
    assert.equal(login.headers.get("x-prime-proxy"), null);
    assert.equal(observed[0].headers["x-prime-proxy"], secret);
    const mutation = await globalThis.fetch(origin + path + "language", {
      method: "POST",
      headers: {
        origin,
        "content-type": "application/json",
        "x-prime-csrf": "csrf-fixture",
        cookie: "prime-local-session=fixture",
      },
      body: JSON.stringify({ language: "az" }),
    });
    assert.equal(mutation.status, 204);
    assert.equal(observed[1].headers["x-prime-csrf"], "csrf-fixture");
    assert.equal(observed[1].headers.cookie, "prime-local-session=fixture");
    const oversized = await globalThis.fetch(origin + path + "language", {
      method: "POST",
      body: "x".repeat(16_385),
    });
    assert.equal(oversized.status, 413);
    assert.equal(observed.length, 2);
  },
);

test("the login and confirmation messages use the selected UI language", () => {
  assert.deepEqual(languages, ["en", "ru", "az"]);
  assert.deepEqual(
    languages.map((locale) => translate(locale, "login")),
    ["Sign in with Discord", "Войти через Discord", "Discord ilə daxil ol"],
  );
  assert.equal(
    new Set(languages.map((locale) => translate(locale, "confirm"))).size,
    3,
  );
});
