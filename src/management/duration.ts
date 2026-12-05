import type { Language } from "../localization.js";

const units = { w: 604800, d: 86400, h: 3600, m: 60, s: 1 } as const;

export function formatDuration(seconds: number, language: Language) {
  const parts: string[] = [];
  const intervals = [
    ["week", units.w],
    ["day", units.d],
    ["hour", units.h],
    ["minute", units.m],
    ["second", units.s],
  ] as const;
  let remaining = Math.max(0, Math.floor(seconds));
  for (const [unit, size] of intervals) {
    const count = Math.floor(remaining / size);
    if (!count && (unit !== "second" || parts.length)) continue;
    parts.push(
      new Intl.NumberFormat(language, {
        style: "unit",
        unit,
        unitDisplay: "short",
      }).format(count),
    );
    remaining %= size;
  }
  return new Intl.ListFormat(language, { style: "short", type: "unit" }).format(
    parts,
  );
}

export function parseDuration(
  input: string,
  maximum: number,
  minimum = 60,
): number | null {
  const value = input.trim().toLowerCase();
  if (
    !/^(?:[1-9][0-9]{0,6}w)?(?:[1-9][0-9]{0,6}d)?(?:[1-9][0-9]{0,6}h)?(?:[1-9][0-9]{0,6}m)?(?:[1-9][0-9]{0,6}s)?$/.test(
      value,
    ) ||
    !value
  )
    return null;
  let seconds = 0;
  for (const part of value.matchAll(/([0-9]+)([wdhms])/g)) {
    seconds += Number(part[1]) * units[part[2] as keyof typeof units];
  }
  return seconds >= minimum && seconds <= maximum ? seconds : null;
}

export const temporaryMaximum = 30 * 86400;
export const temporaryMinimum = 60;
export const timeoutMaximum = 28 * 86400;
