import { and, eq, inArray, sql } from "drizzle-orm";
import {
  platformStaff,
  platformStaffRoles,
  webMemberPolicies,
} from "../db/web-auth.js";
import type { ManagementStore } from "./store.js";
import { capabilities, type Capability } from "./policy.js";
import { z } from "zod";

export function protectedConfig(env: NodeJS.ProcessEnv) {
  const ids = [
    env.MANAGED_GUILD_ID,
    env.PLATFORM_OWNER_DISCORD_ID,
    env.MANAGEMENT_OWNER_DISCORD_ID,
  ];
  if (!ids.some(Boolean)) return;
  const snowflake = z
    .string()
    .refine(
      (id) =>
        /^[1-9]\d{16,19}$/.test(id) && BigInt(id) <= 18446744073709551615n,
    );
  const result = z
    .object({
      MANAGED_GUILD_ID: snowflake,
      PLATFORM_OWNER_DISCORD_ID: snowflake,
      MANAGEMENT_OWNER_DISCORD_ID: snowflake,
      PLATFORM_DEVELOPER_MANAGEMENT: z
        .enum(["read-only", "delegated", "full"])
        .default("read-only"),
      PLATFORM_DEVELOPER_CAPABILITIES: z.string().default(""),
    })
    .safeParse(env);
  if (
    !result.success ||
    result.data.PLATFORM_OWNER_DISCORD_ID ===
      result.data.MANAGEMENT_OWNER_DISCORD_ID
  )
    throw new Error("Invalid management identity configuration");
  const grants = result.data.PLATFORM_DEVELOPER_CAPABILITIES.split(",")
    .map((value) => value.trim())
    .filter(Boolean);
  if (
    grants.some(
      (cap) =>
        !capabilities.includes(cap as Capability) ||
        !staffCapability(cap as Capability),
    )
  )
    throw new Error("Invalid delegated developer capabilities");
  return {
    guildId: result.data.MANAGED_GUILD_ID,
    developerId: result.data.PLATFORM_OWNER_DISCORD_ID,
    ownerId: result.data.MANAGEMENT_OWNER_DISCORD_ID,
    developerManagement: result.data.PLATFORM_DEVELOPER_MANAGEMENT,
    developerGrants: grants,
  };
}

export type PlatformConfig = {
  ownerId?: string | undefined;
  developerId?: string | undefined;
  guildId?: string | undefined;
  developerManagement?: "read-only" | "delegated" | "full";
  developerGrants?: readonly string[];
};
export type Identity = "developer" | "administrator" | "staff";
type Staff = {
  title: string;
  status: string;
  web: boolean;
  bot: boolean;
  expiresAt: Date | null;
};

export function platformIdentity(config: PlatformConfig, id: string): Identity {
  if (id === config.developerId) return "developer";
  return id === config.ownerId ? "administrator" : "staff";
}

export function administerServer(config: PlatformConfig, id: string) {
  const identity = platformIdentity(config, id);
  return (
    identity === "administrator" ||
    (identity === "developer" && config.developerManagement === "full")
  );
}

export function staffCapability(cap: Capability) {
  return (
    !cap.startsWith("verification.") &&
    !["configure", "roles.write", "channels.manage"].includes(cap)
  );
}

export function platformAccess(
  config: PlatformConfig,
  guildId: string,
  id: string,
  staff: Staff | undefined,
  overrides: readonly { capability: string; allowed: boolean }[],
  surface: "web" | "bot",
  role?: { name: string; grants: string[] } | null,
) {
  if (!config.guildId || guildId !== config.guildId)
    return { ok: false, error: "forbidden" } as const;
  const identity = platformIdentity(config, id);
  if (identity === "staff") {
    if (!staff || staff.status === "revoked")
      return { ok: false, error: "forbidden" } as const;
    if (staff.status === "suspended")
      return { ok: false, error: "staffSuspended" } as const;
    if (staff.expiresAt && staff.expiresAt.getTime() <= Date.now())
      return { ok: false, error: "staffExpired" } as const;
    if (!staff[surface]) return { ok: false, error: "forbidden" } as const;
  }
  const individual = new Map(
    overrides.map((row) => [row.capability, row.allowed]),
  );
  const grants = capabilities.filter((cap) => {
    if (cap.startsWith("verification.")) return false;
    if (administerServer(config, id)) return true;
    if (identity === "developer")
      return (
        (config.developerManagement === "delegated" &&
          staffCapability(cap) &&
          config.developerGrants?.includes(cap)) ||
        cap.endsWith(".read") ||
        ["announcement.history", "automod.view", "automod.history"].includes(
          cap,
        )
      );
    return (
      staffCapability(cap) &&
      (individual.get(cap) ?? role?.grants.includes(cap) ?? false)
    );
  });
  const title =
    identity === "staff"
      ? staff?.title === "Staff" && role
        ? role.name
        : (staff?.title ?? "Staff")
      : identity === "developer"
        ? "Platform Developer"
        : "eSports Administrator";
  return {
    ok: true,
    identity,
    title,
    grants,
    decisions: new Map<Capability, boolean>(
      capabilities.map((cap) => [cap, grants.includes(cap)]),
    ),
  } as const;
}

export function createPlatformDirectory(db: ManagementStore["db"]) {
  return {
    async access(
      config: PlatformConfig,
      guildId: string,
      id: string,
      surface: "web" | "bot",
    ) {
      if (
        !config.guildId ||
        config.guildId !== guildId ||
        platformIdentity(config, id) !== "staff"
      )
        return platformAccess(config, guildId, id, undefined, [], surface);
      const [account, overrides] = await Promise.all([
        db
          .select({ staff: platformStaff, role: platformStaffRoles })
          .from(platformStaff)
          .leftJoin(
            platformStaffRoles,
            and(
              eq(platformStaff.guildId, platformStaffRoles.guildId),
              eq(platformStaff.roleId, platformStaffRoles.id),
            ),
          )
          .where(
            and(
              eq(platformStaff.guildId, guildId),
              eq(platformStaff.userId, id),
            ),
          )
          .limit(1),
        db
          .select()
          .from(webMemberPolicies)
          .where(
            and(
              eq(webMemberPolicies.guildId, guildId),
              eq(webMemberPolicies.userId, id),
            ),
          ),
      ]);
      return platformAccess(
        config,
        guildId,
        id,
        account[0]?.staff,
        overrides,
        surface,
        account[0]?.role,
      );
    },
    async login(guildId: string, id: string) {
      await db
        .update(platformStaff)
        .set({
          status: "active",
          firstLoginAt: sql`coalesce(${platformStaff.firstLoginAt},now())`,
          lastLoginAt: new Date(),
        })
        .where(
          and(
            eq(platformStaff.guildId, guildId),
            eq(platformStaff.userId, id),
            eq(platformStaff.web, true),
            inArray(platformStaff.status, ["invited", "active"]),
          ),
        );
    },
  };
}
