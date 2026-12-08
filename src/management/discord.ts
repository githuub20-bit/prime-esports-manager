import {
  ChannelType,
  DiscordAPIError,
  DiscordjsError,
  OverwriteType,
  PermissionFlagsBits as P,
  type Guild,
  type GuildMember,
  type GuildTextBasedChannel,
} from "discord.js";
import { permitted, type Capability, type Policy } from "./policy.js";
import { applicationDecision, webAccessContext } from "./web-access-context.js";

export class Rejection extends Error {
  constructor(
    readonly reason:
      | "denied"
      | "invalid"
      | "conflict"
      | "missing"
      | "confirmationInvalid"
      | "temporaryWouldExpire"
      | "temporaryTooLong"
      | "channelUnavailable"
      | "channelType"
      | "channelBotPermissions",
  ) {
    super(reason);
  }
}

export function requireCondition(
  value: unknown,
  reason: Rejection["reason"] = "denied",
): asserts value {
  if (!value) throw new Rejection(reason);
}

export async function member(guild: Guild, id: string) {
  try {
    return await guild.members.fetch({ user: id, force: true });
  } catch (error) {
    if (error instanceof DiscordAPIError && error.code === 10007) return null;
    throw error;
  }
}

export async function authorizeStaff(
  guild: Guild,
  actorId: string,
  policies: Policy[],
  capability: Capability,
): Promise<GuildMember> {
  const actor = await member(guild, actorId);
  const decision = applicationDecision(guild.id, actorId, capability);
  requireCondition(
    actor &&
      (decision ??
        permitted(
          actor.id === guild.ownerId,
          actor.permissions.has(P.Administrator),
          new Set(actor.roles.cache.keys()),
          policies,
          capability,
        )),
  );
  return actor;
}

function fetchGuildChannel(guild: Guild, id: string) {
  return guild.channels.fetch(id, { force: true }).catch((error: unknown) => {
    if (
      (error instanceof DiscordAPIError &&
        [10003, 50001, 50013].includes(Number(error.code))) ||
      (error instanceof DiscordjsError && error.code === "GuildChannelUnowned")
    )
      return null;
    throw error;
  });
}

export async function textChannel(
  guild: Guild,
  id: string,
): Promise<GuildTextBasedChannel> {
  const channel = await fetchGuildChannel(guild, id);
  requireCondition(
    channel?.isTextBased() && channel.guildId === guild.id,
    "invalid",
  );
  return channel;
}

export const destinationChannelTypes = [
  ChannelType.GuildText,
  ChannelType.GuildAnnouncement,
] as const;

export async function selectedRole(guild: Guild, id: string) {
  requireCondition(snowflakePattern.test(id), "invalid");
  const role = await guild.roles.fetch(id, { force: true });
  requireCondition(role?.id === id && role.guild.id === guild.id, "invalid");
  return role;
}

export async function selectedMember(guild: Guild, id: string) {
  requireCondition(snowflakePattern.test(id), "invalid");
  const target = await member(guild, id);
  requireCondition(
    target?.id === id && target.guild.id === guild.id,
    "invalid",
  );
  return target;
}

export async function selectedTextChannel(
  guild: Guild,
  actor: GuildMember,
  id: string,
) {
  requireCondition(
    snowflakePattern.test(id) && actor.guild.id === guild.id,
    "channelUnavailable",
  );
  const channel = await fetchGuildChannel(guild, id);
  requireCondition(
    channel?.id === id && channel.guildId === guild.id,
    "channelUnavailable",
  );
  requireCondition(
    channel.type === ChannelType.GuildText ||
      channel.type === ChannelType.GuildAnnouncement,
    "channelType",
  );
  requireCondition(
    channel.permissionsFor(actor).has(P.ViewChannel),
    "channelUnavailable",
  );
  return channel;
}

export async function destinationChannel(
  guild: Guild,
  actor: GuildMember,
  id: string,
  history = false,
) {
  const channel = await selectedTextChannel(guild, actor, id);
  const bot = await selectedMember(guild, guild.client.user.id);
  const permissions = [
    P.ViewChannel,
    P.SendMessages,
    P.EmbedLinks,
    ...(history ? [P.ReadMessageHistory] : []),
  ];
  requireCondition(
    channel.isSendable() && channel.permissionsFor(bot).has(permissions),
    "channelBotPermissions",
  );
  return channel;
}

export function privateModerationDestination(
  channel: GuildTextBasedChannel,
  policies: Policy[],
  capability: Capability = "automod.history",
) {
  const { guild } = channel;
  if (
    channel.isThread() ||
    channel.permissionsFor(guild.roles.everyone).has(P.ViewChannel)
  )
    return false;
  const bot = guild.members.me;
  return channel.permissionOverwrites.cache.every((overwrite) => {
    if (!overwrite.allow.has(P.ViewChannel)) return true;
    if (overwrite.type === OverwriteType.Member)
      return overwrite.id === guild.ownerId || overwrite.id === bot?.id;
    const role = guild.roles.cache.get(overwrite.id);
    if (!role) return false;
    if (role.managed && bot?.roles.cache.has(role.id)) return true;
    if (webAccessContext.getStore()) return false;
    return permitted(
      false,
      role.permissions.has(P.Administrator),
      new Set([role.id]),
      policies,
      capability,
    );
  });
}

// Reject recognizable authentication material before storing or displaying staff-entered text.
export function safeUserText(value: string) {
  return !/(?:postgres(?:ql)?:\/\/|mongodb(?:\+srv)?:\/\/|https?:\/\/[^\s/]+:[^\s/]+@|discord(?:app)?\.com\/api(?:\/v\d+)?\/webhooks\/|\b(?:authorization|password|passwd|token|api[_ -]?key|şifrə|пароль|токен)\s*[:=]|\bBearer\s+[\w.-]{12,}|[\w-]{20,}\.[\w-]{6,}\.[\w-]{20,})/iu.test(
    value,
  );
}

export const uuidPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const snowflakePattern = /^[1-9][0-9]{16,19}$/;
