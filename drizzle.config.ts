import { defineConfig } from "drizzle-kit";

export default defineConfig({
  dialect: "postgresql",
  schema: [
    "./src/db/schema.ts",
    "./src/db/management.ts",
    "./src/db/suite.ts",
    "./src/db/announcements.ts",
    "./src/db/automod.ts",
    "./src/db/verification.ts",
    "./src/db/web-auth.ts",
  ],
  out: "./drizzle",
});
