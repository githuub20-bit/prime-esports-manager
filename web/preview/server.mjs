import { spawn, spawnSync } from "node:child_process";
import console from "node:console";
import { existsSync } from "node:fs";
import { createServer, request } from "node:http";
import process from "node:process";
import { fileURLToPath, URL } from "node:url";
import { previewApi } from "./fixtures.mjs";

const host = "127.0.0.1";
const port = 3128;
const nextPort = 3129;
const origin = `http://${host}:${port}`;
const prefix = "/api/v1/management/";
const handle = previewApi(origin);
const nextBin = "node_modules/next/dist/bin/next";
const nextOptions = {
  cwd: fileURLToPath(new URL("../", import.meta.url)),
  env: {
    ...process.env,
    NODE_ENV: "production",
    MANAGEMENT_BACKEND_ORIGIN: "",
    MANAGEMENT_PROXY_SECRET: "",
    NEXT_TELEMETRY_DISABLED: "1",
  },
  stdio: "inherit",
  windowsHide: true,
};
let next;

if (
  process.argv.includes("--rebuild") ||
  !existsSync(new URL("../.next/BUILD_ID", import.meta.url))
) {
  const build = spawnSync(
    process.execPath,
    [nextBin, "build", "--webpack"],
    nextOptions,
  );
  if (build.error) throw build.error;
  if (build.status !== 0) process.exit(build.status ?? 1);
}

const server = createServer(async (incoming, outgoing) => {
  if (incoming.headers.host !== `${host}:${port}`) {
    outgoing.writeHead(421).end();
    return;
  }
  const url = new URL(origin + incoming.url);
  if (url.pathname.startsWith(prefix)) {
    try {
      await handle(incoming, outgoing, url, url.pathname.slice(prefix.length));
    } catch {
      if (!outgoing.headersSent) outgoing.writeHead(400);
      outgoing.end();
    }
    return;
  }
  if (url.pathname !== "/" && !url.pathname.startsWith("/_next/static/")) {
    outgoing.writeHead(404).end();
    return;
  }
  if (incoming.method !== "GET" && incoming.method !== "HEAD") {
    outgoing.writeHead(405).end();
    return;
  }
  const client = request(
    {
      host,
      port: nextPort,
      path: url.pathname + url.search,
      method: incoming.method,
    },
    (response) => {
      outgoing.writeHead(response.statusCode, response.headers);
      response.pipe(outgoing);
    },
  );
  client.on("error", () => {
    outgoing.writeHead(503, { "content-type": "text/plain; charset=utf-8" });
    outgoing.end("The local dashboard is starting. Refresh in a few seconds.");
  });
  client.end();
});

server.on("error", (error) => {
  console.error(error.message);
  process.exitCode = 1;
});
server.listen(port, host, () => {
  next = spawn(
    process.execPath,
    [nextBin, "start", "--hostname", host, "--port", String(nextPort)],
    nextOptions,
  );
  next.on("exit", (code) => {
    server.close();
    process.exitCode = code ?? 1;
  });
  console.log(`Prime Tanki eSports demo · ${origin}`);
});

for (const signal of ["SIGINT", "SIGTERM"]) {
  process.once(signal, () => {
    server.close();
    next?.kill();
  });
}
