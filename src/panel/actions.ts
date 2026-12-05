import {
  parseDuration,
  temporaryMaximum,
  temporaryMinimum,
} from "../management/duration.js";
import type { Capability } from "../management/policy.js";

export const memberActions = [
  "warn",
  "timeout",
  "untimeout",
  "kick",
  "ban",
] as const;
export const channelActions = ["purge", "slowmode", "lock", "unlock"] as const;
export const assignmentActions = ["extend", "shorten", "cancel"] as const;
export const assignedRoleActions = ["add", "remove", "temp"] as const;
export const mutationCaps = {
  warn: "moderation.member",
  timeout: "moderation.member",
  untimeout: "moderation.member",
  kick: "moderation.member",
  ban: "moderation.member",
  unban: "moderation.member",
  purge: "moderation.channel",
  slowmode: "moderation.channel",
  lock: "moderation.channel",
  unlock: "moderation.channel",
  extend: "temporary.write",
  shorten: "temporary.write",
  cancel: "temporary.write",
  add: "roles.write",
  remove: "roles.write",
  temp: "temporary.write",
} as const satisfies Record<string, Capability>;
export const durationUnits = {
  s: "seconds",
  m: "minutes",
  h: "hours",
  d: "days",
  w: "weeks",
} as const;
export function temporaryDuration(amount: string, unit: string) {
  const result = validateTemporaryDuration(amount, unit);
  return "value" in result ? result.value : null;
}

export function validateTemporaryDuration(amount: string, unit: string) {
  if (!Object.hasOwn(durationUnits, unit))
    return { error: "durationUnitRequired" } as const;
  if (!/^[1-9]\d{0,6}$/.test(amount))
    return { error: "durationWholeNumber" } as const;
  const value = amount + unit;
  return parseDuration(value, temporaryMaximum, temporaryMinimum) === null
    ? ({ error: "durationOutOfRange" } as const)
    : { value };
}
export type PanelMutation = keyof typeof mutationCaps;
export function isPanelMutation(value: string): value is PanelMutation {
  return Object.hasOwn(mutationCaps, value);
}
export function includesAction(group: readonly string[], value: string) {
  return group.includes(value);
}
