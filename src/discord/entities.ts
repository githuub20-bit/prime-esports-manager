import { escapeMarkdown, type Guild } from "discord.js";
import type { Language } from "../localization.js";
import { ui } from "../localization/workflows.js";
import { member, snowflakePattern } from "../management/discord.js";

export function entityDirectory(
  guild: Guild,
  fresh = false,
  onError?: (error: unknown) => void,
) {
  const pending = new Map<string, Promise<unknown>>();
  function resolve<T>(
    kind: string,
    id: string | undefined,
    fetch: (id: string) => Promise<T | null>,
  ) {
    if (!id || !snowflakePattern.test(id)) return Promise.resolve(null);
    const key = kind + ":" + id;
    const previous = pending.get(key);
    if (previous) return previous as Promise<T | null>;
    const result = Promise.resolve()
      .then(() => fetch(id))
      .catch((error) => {
        onError?.(error);
        return null;
      });
    pending.set(key, result);
    return result;
  }
  return {
    member: (id?: string) =>
      resolve("member", id, async (key) => {
        const entry =
          (!fresh && guild.members.cache?.get(key)) ||
          (await member(guild, key));
        return entry?.guild?.id === guild.id ? entry : null;
      }),
    role: (id?: string) =>
      resolve("role", id, async (key) => {
        const entry =
          (!fresh && guild.roles.cache?.get(key)) ||
          (await guild.roles.fetch(key, { force: fresh }));
        return entry?.guild?.id === guild.id ? entry : null;
      }),
    channel: (id?: string) =>
      resolve("channel", id, async (key) => {
        const entry = await guild.channels.fetch(key, { force: fresh });
        return entry?.guildId === guild.id ? entry : null;
      }),
  };
}

export function entityName(value: string) {
  return escapeMarkdown(value.replace(/[\r\n]/g, " ").slice(0, 100)).replaceAll(
    "@",
    "@\u200b",
  );
}

export function displayMember(
  language: Language,
  member: Awaited<ReturnType<ReturnType<typeof entityDirectory>["member"]>>,
) {
  if (!member) return ui(language, "unavailableUser");
  const username = member.user?.username;
  const display = member.displayName || username;
  return [
    display ? entityName(display) : "",
    username && username !== display ? "\\@" + entityName(username) : "",
    "<@" + member.id + ">",
  ]
    .filter(Boolean)
    .join(" · ");
}

export function displayRole(
  language: Language,
  role: Awaited<ReturnType<ReturnType<typeof entityDirectory>["role"]>>,
) {
  return role
    ? entityName(role.name) + " · <@&" + role.id + ">"
    : ui(language, "unavailableRole");
}

export function displayChannel(
  language: Language,
  channel: Awaited<ReturnType<ReturnType<typeof entityDirectory>["channel"]>>,
) {
  return channel
    ? "#" + entityName(channel.name) + " · <#" + channel.id + ">"
    : ui(language, "unavailableChannel");
}
