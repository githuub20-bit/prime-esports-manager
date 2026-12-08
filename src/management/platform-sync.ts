import { Events, type Client, type Guild } from "discord.js";

export function createPlatformSync(client: Client, guildId: string) {
  let pending: Promise<void> | undefined;
  let lastAttempt = 0;
  let lastSuccess: string | null = null;
  let lastEvent: string | null = null;
  let lastFailure: string | null = null;
  let counts: { channels: number; roles: number; members: number } | null =
    null;

  async function reconcile() {
    if (pending) return pending;
    if (Date.now() - lastAttempt < 15_000) return;
    const guild = client.guilds.cache.get(guildId);
    if (!client.isReady() || !guild?.available) return;
    lastAttempt = Date.now();
    pending = Promise.all([guild.channels.fetch(), guild.roles.fetch()])
      .then(([channels, roles]) => {
        counts = {
          channels: channels.size,
          roles: roles.size,
          members: guild.memberCount,
        };
        lastSuccess = new Date().toISOString();
        lastFailure = null;
      })
      .catch(() => {
        lastFailure = new Date().toISOString();
      })
      .finally(() => {
        pending = undefined;
      });
    return pending;
  }

  function changed(guild: Guild) {
    if (guild.id !== guildId) return;
    lastEvent = new Date().toISOString();
    if (!counts) return;
    counts = {
      channels: guild.channels.cache.filter((channel) => !channel.isThread())
        .size,
      roles: guild.roles.cache.size,
      members: guild.memberCount,
    };
  }

  client.on(Events.ClientReady, () => void reconcile());
  client.on(Events.ShardResume, () => void reconcile());
  client.on(Events.GuildAvailable, (guild) => {
    if (guild.id === guildId) void reconcile();
  });
  client.on(Events.ChannelCreate, (channel) => changed(channel.guild));
  client.on(Events.ChannelDelete, (channel) => {
    if ("guild" in channel) changed(channel.guild);
  });
  client.on(Events.ChannelUpdate, (_old, channel) => {
    if ("guild" in channel) changed(channel.guild);
  });
  client.on(Events.GuildRoleCreate, (role) => changed(role.guild));
  client.on(Events.GuildRoleDelete, (role) => changed(role.guild));
  client.on(Events.GuildRoleUpdate, (_old, role) => changed(role.guild));
  client.on(Events.GuildMemberAdd, (member) => changed(member.guild));
  client.on(Events.GuildMemberUpdate, (_old, member) => changed(member.guild));
  client.on(Events.GuildMemberRemove, (member) => changed(member.guild));
  return {
    reconcile,
    status: () => ({
      running: !!pending,
      lastSuccess,
      lastEvent,
      lastFailure,
      counts,
      stale:
        !client.isReady() ||
        client.guilds.cache.get(guildId)?.available !== true ||
        !lastSuccess,
      heartbeatMs:
        client.isReady() && client.ws.ping >= 0 ? client.ws.ping : null,
    }),
  };
}
