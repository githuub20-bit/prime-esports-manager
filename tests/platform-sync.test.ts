import { EventEmitter } from "node:events";
import { Collection, Events, type Client, type Guild } from "discord.js";
import { expect, test, vi } from "vitest";
import { createPlatformSync } from "../src/management/platform-sync.js";

test("reconciles the configured guild, coalesces requests and marks disconnected data stale", async () => {
  const events = new EventEmitter();
  const channels = new Collection([["1", { isThread: () => false }]]);
  const roles = new Collection([
    ["1", {}],
    ["2", {}],
  ]);
  const guild = {
    id: "managed",
    available: true,
    memberCount: 4,
    channels: { cache: channels, fetch: vi.fn().mockResolvedValue(channels) },
    roles: { cache: roles, fetch: vi.fn().mockResolvedValue(roles) },
  };
  let ready = true;
  const client = Object.assign(events, {
    guilds: { cache: new Map([["managed", guild]]) },
    isReady: () => ready,
    ws: { ping: 32 },
  }) as unknown as Client;
  const sync = createPlatformSync(client, guild.id);
  expect(sync.status().stale).toBe(true);
  await Promise.all([sync.reconcile(), sync.reconcile()]);
  expect(guild.channels.fetch).toHaveBeenCalledTimes(1);
  expect(sync.status()).toMatchObject({
    counts: { channels: 1, roles: 2, members: 4 },
    stale: false,
    heartbeatMs: 32,
  });
  events.emit(Events.GuildRoleCreate, { guild: { id: "foreign" } as Guild });
  expect(sync.status().lastEvent).toBeNull();
  guild.memberCount = 5;
  events.emit(Events.GuildMemberAdd, { guild });
  expect(sync.status()).toMatchObject({
    counts: { members: 5 },
    lastEvent: expect.any(String),
  });
  ready = false;
  expect(sync.status()).toMatchObject({ stale: true, heartbeatMs: null });
});
