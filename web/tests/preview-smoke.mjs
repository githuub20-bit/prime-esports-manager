import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer } from "node:http";
import { test } from "node:test";
import { URL } from "node:url";
import { previewApi } from "../preview/fixtures.mjs";

test("the demo uses only in-memory data and rejects requests missing its local mutation headers", async (context) => {
  let origin;
  let api;
  const server = createServer((request, response) => {
    const url = new URL(request.url, origin);
    void api(request, response, url, url.pathname.slice(1));
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  context.after(() => new Promise((resolve) => server.close(resolve)));
  origin = "http://127.0.0.1:" + server.address().port;
  api = previewApi(origin);
  const session = await (await globalThis.fetch(origin + "/session")).json();
  assert.match(session.guild, /DEMO DATA/);

  const create = {
    method: "POST",
    body: JSON.stringify({ action: "create", name: "demo-cup", type: "text" }),
  };
  assert.equal(
    (await globalThis.fetch(origin + "/channel", create)).status,
    403,
  );
  const response = await globalThis.fetch(origin + "/channel", {
    ...create,
    headers: { origin, "x-prime-csrf": session.csrf },
  });
  assert.equal(response.status, 204);
  const channels = await (
    await globalThis.fetch(origin + "/channels?q=cup")
  ).json();
  assert.deepEqual(
    channels.items.map(({ name }) => name),
    ["demo-cup"],
  );
  assert.equal(
    (await globalThis.fetch(origin + "/verification-setup")).status,
    404,
  );
  const post = (path, body) =>
    globalThis.fetch(origin + path, {
      method: "POST",
      headers: { origin, "x-prime-csrf": session.csrf },
      body: JSON.stringify(body),
    });
  assert.equal((await globalThis.fetch(origin + "/developer")).status, 403);
  assert.equal(
    (await post("/demo-identity", { identity: "suspended" })).status,
    403,
  );
  assert.equal(
    (await post("/demo-identity", { identity: "guest" })).status,
    403,
  );
  assert.equal(
    (await post("/demo-identity", { identity: "developer" })).status,
    204,
  );
  assert.equal((await globalThis.fetch(origin + "/developer")).status, 200);
  assert.equal(
    (await post("/demo-identity", { identity: "owner" })).status,
    204,
  );
  assert.equal(
    (
      await post("/staff-member-policy", {
        id: "123456789012345684",
        capability: "moderation.member",
        allowed: false,
      })
    ).status,
    204,
  );
  assert.equal(
    (await post("/demo-identity", { identity: "moderator" })).status,
    204,
  );
  const restricted = await (await globalThis.fetch(origin + "/session")).json();
  assert.equal(restricted.portalOwner, false);
  assert.equal(restricted.grants.includes("moderation.member"), false);
  for (const path of [
    "/role",
    "/channel",
    "/staff",
    "/staff-member-policy",
    "/operations",
  ]) {
    assert.equal((await post(path, { action: "warn" })).status, 403);
  }
  api = previewApi(origin);
  const clean = await (
    await globalThis.fetch(origin + "/channels?q=cup")
  ).json();
  assert.deepEqual(clean.items, []);
});
