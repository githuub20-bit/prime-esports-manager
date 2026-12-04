import { createServer } from "node:http";
import { expect, it } from "vitest";
import { createHealthApp } from "../src/health.js";

it("serves liveness independently and requires both dependencies for readiness", async () => {
  const status = { gateway: false, database: false };
  let serving = true;
  const server = createServer(
    createHealthApp(
      () => status,
      () => serving,
    ),
  );
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  try {
    const address = server.address();
    if (!address || typeof address === "string")
      throw new Error("Missing test listener address");
    const origin = "http://127.0.0.1:" + address.port;
    const probe = async (path: string, statusCode: number, body: string) => {
      const response = await fetch(origin + path);
      expect(response.status).toBe(statusCode);
      expect(response.headers.get("cache-control")).toBe("no-store");
      expect(await response.json()).toEqual({ status: body });
    };
    await probe("/healthz", 200, "alive");
    await probe("/readyz", 503, "unavailable");
    status.gateway = true;
    await probe("/readyz", 503, "unavailable");
    status.database = true;
    await probe("/readyz", 200, "ready");
    status.database = false;
    await probe("/readyz", 503, "unavailable");
    status.database = true;
    serving = false;
    await probe("/readyz", 503, "unavailable");
  } finally {
    await new Promise<void>((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve())),
    );
  }
});
