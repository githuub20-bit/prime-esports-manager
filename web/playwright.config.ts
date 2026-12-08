import { defineConfig, devices } from "@playwright/test";

const port = 3127;
export default defineConfig({
  testDir: "./tests",
  testMatch: "**/*.browser.ts",
  workers: 1,
  use: {
    ...devices["Desktop Chrome"],
    baseURL: "http://127.0.0.1:" + port,
    ...(process.env.PRIME_TEST_BROWSER === "msedge"
      ? { channel: "msedge" }
      : {}),
  },
  webServer: {
    command: `node node_modules/next/dist/bin/next start --hostname 127.0.0.1 --port ${port}`,
    url: "http://127.0.0.1:" + port,
    timeout: 45_000,
    reuseExistingServer: false,
    env: {
      MANAGEMENT_BACKEND_ORIGIN: "",
      MANAGEMENT_PROXY_SECRET: "",
    },
  },
});
