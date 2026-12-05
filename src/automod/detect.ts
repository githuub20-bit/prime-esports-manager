import { createHash } from "node:crypto";
import {
  categories,
  type Action,
  type Category,
  type Policy,
} from "./policy.js";

export interface Context {
  text: string;
  channel: string;
  parent?: string | undefined;
  category?: string | undefined;
  user: string;
  roles: readonly string[];
  usersMentioned?: number;
  rolesMentioned?: number;
  massMention?: boolean;
}
export interface Match {
  category: Category;
  severity: number;
  action: Action;
  seconds: number;
  confidence?: number;
  reviewOnly?: boolean;
}
const tokenPattern = /[\p{L}\p{N}]+/gu;
const urlPattern =
  /\bhttps?:\/\/[^\s<>{}"'\x60]+|(?<![\p{L}\p{N}@._/-])(?:[\p{L}\p{N}](?:[\p{L}\p{N}-]{0,61}[\p{L}\p{N}])?\.)+[\p{L}]{2,63}(?::\d{1,5})?(?:\/[^\s<>{}"'\x60]*)?(?![\p{L}\p{N}-])/giu;
const explicitUrlPattern =
  /(?:https?:\/\/|www\.|discord\.gg\/|discord(?:app)?\.com\/invite\/)[^\s<>{}"'\x60]+/giu;
export function normalize(text: string) {
  return text
    .slice(0, 4000)
    .normalize("NFKC")
    .toLowerCase()
    .replace(/\p{Cf}/gu, "");
}
function tokens(text: string) {
  return text.match(tokenPattern) ?? [];
}
const lookalikes: Record<string, string> = {
  а: "a",
  е: "e",
  о: "o",
  р: "p",
  с: "c",
  х: "x",
  у: "y",
  к: "k",
  м: "m",
  т: "t",
  в: "b",
  н: "h",
  і: "i",
  "0": "o",
  "1": "i",
  "3": "e",
  "4": "a",
  "5": "s",
  "7": "t",
  "@": "a",
  $: "s",
};
const transliteration: Record<string, string> = {
  хуй: "khuy",
  блядь: "blyad",
  пизда: "pizda",
  сука: "suka",
  мудак: "mudak",
};
function skeleton(text: string) {
  return text
    .replace(
      /[аеорсхуктмвні013457@$]/gu,
      (character) => lookalikes[character] ?? character,
    )
    .replace(/(.)\1+/gu, "$1");
}
function candidates(text: string) {
  const words = text.match(/[\p{L}\p{N}@$]+/gu) ?? [];
  const output = new Set<string>();
  for (let index = 0; index < words.length; index++) {
    let joined = "";
    for (let end = index; end < Math.min(index + 12, words.length); end++) {
      const word = words[end]!;
      joined += skeleton(word);
      if (joined.length > 80) break;
      output.add(joined);
    }
  }
  return output;
}
const vocabulary = {
  en: "the and this that with from please have your you are can will for what when team play match want going thanks hello everyone today should need",
  ru: "это как что для или уже если тебе меня тебя здесь там привет спасибо игра играть команда давай сегодня можно надо будет просто почему который очень",
  az: "salam üçün ilə mən sən biz siz çox necə nə var yox olan belə kimi oyun komanda bu bugün yaxşı sağ ol istəyirəm mənim gələk",
};
const lexicons = Object.entries(vocabulary).map(([code, words]) => ({
  code,
  words: new Set(words.split(" ")),
}));
export function languageOf(text: string, policy: Policy["language"]) {
  const cleaned = text.replace(urlPattern, " ").replace(/<[^>]{1,100}>/g, " ");
  const gaming = new Set(
    policy.gaming.flatMap((term) => tokens(normalize(term))),
  );
  const words = tokens(cleaned).filter(
    (word) => !gaming.has(word) && /\p{L}/u.test(word),
  );
  if (
    words.join("").length < policy.minimum ||
    words.length < 4 ||
    /^\s*[!/]/.test(text)
  )
    return { code: "unknown", confidence: 0 };
  const scores = lexicons
    .map(({ code, words: lexicon }) => ({
      code,
      score: new Set(words.filter((word) => lexicon.has(word))).size,
    }))
    .sort((a, b) => b.score - a.score);
  const [first, second] = scores;
  if (!first || first.score < 3 || first.score / new Set(words).size < 0.18)
    return { code: "unknown", confidence: 0 };
  const confidence =
    first.score / scores.reduce((sum, item) => sum + item.score, 0);
  return {
    code: second?.score && confidence < 0.8 ? "mixed" : first.code,
    confidence,
  };
}

export function urls(text: string) {
  return [...text.slice(0, 4000).matchAll(urlPattern)]
    .slice(0, 100)
    .flatMap(([value]) => {
      try {
        const trimmed = value.replace(/[),!?]+$/g, "");
        return [
          new URL(/^https?:/i.test(trimmed) ? trimmed : "https://" + trimmed),
        ];
      } catch {
        return [];
      }
    });
}
const hostname = (url: URL) => url.hostname.toLowerCase().replace(/\.$/, "");
const isInvite = (host: string) =>
  ["discord.gg", "discord.com", "discordapp.com", "www.discord.com"].includes(
    host,
  );
function blocked(url: URL, policy: Policy["links"]) {
  const host = hostname(url);
  const invite =
    host === "discord.gg"
      ? url.pathname.split("/")[1]
      : url.pathname.match(/^\/invite\/([^/]+)/i)?.[1];
  if (
    policy.destinations.some((value) => new URL(value).href === url.href) ||
    policy.block.includes(host)
  )
    return true;
  if (
    policy.suspicious &&
    (url.username ||
      url.password ||
      host.includes("xn--") ||
      host.startsWith("[") ||
      /^\d+(?:\.\d+){3}$/.test(host))
  )
    return true;
  if (isInvite(host) && invite && policy.blockInvites)
    return !policy.invites.includes(invite);
  return policy.allowOnly && !policy.allow.includes(host);
}

type Observation = {
  time: number;
  id: string;
  hash: string;
  links: string[];
  features: string[];
};
const digest = (text: string) =>
  createHash("sha256").update(text).digest("hex").slice(0, 24);
export class FloodTracker {
  private readonly buckets = new Map<string, Observation[]>();

  observe(
    context: Context,
    messageId: string,
    policy: Policy["spam"],
    now = Date.now(),
  ) {
    const key = context.channel + ":" + context.user;
    const text = tokens(normalize(context.text)).join(" ");
    const features = [...new Set(text.split(" ").filter(Boolean))]
      .slice(0, 40)
      .map(digest);
    const row = {
      time: now,
      id: messageId,
      hash: digest(text),
      links: urls(context.text)
        .slice(0, 8)
        .map((url) => digest(url.href)),
      features,
    };
    const preceding = (this.buckets.get(key) ?? []).filter(
      (item) => item.id !== messageId && now - item.time < policy.window * 1000,
    );
    this.buckets.delete(key);
    const next = [...preceding, row].slice(-30);
    this.buckets.set(key, next);
    if (this.buckets.size > 1000)
      this.buckets.delete(this.buckets.keys().next().value!);
    return (
      next.length >= policy.messages ||
      (text.length >= 8 &&
        next.filter((item) => item.hash === row.hash).length >=
          policy.identical) ||
      (features.length >= 5 &&
        next.filter((item) => {
          const shared = item.features.filter((value) =>
            features.includes(value),
          ).length;
          return (
            shared / (features.length + item.features.length - shared) >= 0.8
          );
        }).length >= policy.similar) ||
      row.links.some(
        (link) =>
          next.filter((item) => item.links.includes(link)).length >=
          policy.links,
      )
    );
  }
}

export function detect(
  policy: Policy,
  context: Context,
  flood = false,
  only?: Category,
) {
  const text = normalize(context.text);
  const wordText = text
    .replace(explicitUrlPattern, " ")
    .replace(/<[^>]{1,100}>/g, " ");
  const clean = tokens(wordText);
  const phrase = " " + clean.join(" ") + " ";
  const language = languageOf(text, policy.language);
  const matches: Match[] = [];
  const exemptions: string[] = [];
  const { channel, parent, category, user, roles } = context;
  if (
    (policy.channels.include.length &&
      !policy.channels.include.some((id) => id === channel || id === parent)) ||
    policy.channels.exclude.some((id) => id === channel || id === parent)
  ) {
    return { matches, exemptions: ["channel-scope"], language, text };
  }
  function exempt(rule: Category) {
    for (const [scope, config] of [
      ["global", policy.exemptions.global],
      [rule, policy.exemptions[rule]],
    ] as const) {
      if (!config) continue;
      const reason = config.users.includes(user)
        ? "user"
        : roles.some((id) => config.roles.includes(id))
          ? "role"
          : config.channels.some((id) => id === channel || id === parent)
            ? "channel"
            : category && config.categories.includes(category)
              ? "category"
              : rule !== "words" &&
                  phrase.trim() &&
                  config.terms.some(
                    (term) =>
                      tokens(normalize(term)).join(" ") === phrase.trim(),
                  )
                ? "term"
                : undefined;
      if (reason) {
        exemptions.push(rule + ":" + scope + ":" + reason);
        return true;
      }
    }
    return false;
  }
  for (const category of categories) {
    const rule = policy.rules[category];
    if ((only ? only !== category : !rule.enabled) || exempt(category))
      continue;
    const emit = (options: Partial<Match> = {}) =>
      matches.push({
        category,
        severity: rule.severity,
        action: rule.action,
        seconds: rule.seconds,
        ...options,
      });
    if (category === "words") {
      const allowed = [
        ...policy.exemptions.global.terms,
        ...(policy.exemptions.words?.terms ?? []),
      ];
      let filtered = phrase;
      for (const term of allowed) {
        const normalized = tokens(normalize(term)).join(" ");
        const boundary = " " + normalized + " ";
        if (!normalized || !filtered.includes(boundary)) continue;
        // A gap also prevents matches from joining words across an exempt phrase.
        while (filtered.includes(boundary))
          filtered = filtered.replaceAll(boundary, " \0 ");
        exemptions.push("words:term");
      }
      const aggressive = policy.settings.aggressive
        ? new Set(
            (filtered === phrase ? [wordText] : filtered.split("\0")).flatMap(
              (segment) => [...candidates(segment)],
            ),
          )
        : new Set<string>();
      let direct = 0;
      let evasion = 0;
      for (const item of policy.words) {
        if (!item.enabled) continue;
        const term = tokens(normalize(item.term)).join(" ");
        if (filtered.includes(" " + term + " "))
          direct = Math.max(direct, item.severity);
        else if (
          aggressive.has(skeleton(term.replaceAll(" ", ""))) ||
          (transliteration[term] && aggressive.has(transliteration[term]))
        )
          evasion = Math.max(evasion, item.severity);
      }
      if (direct) emit({ severity: direct, confidence: 1 });
      else if (evasion)
        emit({
          severity: evasion,
          confidence: 0.65,
          ...(policy.settings.aggressiveReview
            ? { action: "review", reviewOnly: true }
            : {}),
        });
    }
    if (category === "language") {
      const expected =
        policy.language.channels[channel] ??
        (parent ? policy.language.channels[parent] : undefined);
      if (
        expected &&
        language.code !== expected &&
        language.confidence >= policy.language.confidence &&
        !["unknown", "mixed"].includes(language.code)
      )
        emit({ confidence: language.confidence });
    }
    if (
      category === "links" &&
      urls(context.text).some((url) => blocked(url, policy.links))
    )
      emit();
    if (
      category === "mentions" &&
      ((context.usersMentioned ?? 0) >= policy.mentions.users ||
        (context.rolesMentioned ?? 0) >= policy.mentions.roles ||
        (context.massMention &&
          ((policy.mentions.everyone && /@everyone\b/.test(text)) ||
            (policy.mentions.here && /@here\b/.test(text)))))
    )
      emit();
    if (category === "spam") {
      const raw = context.text.slice(0, 4000);
      const humanText = raw
        .replace(urlPattern, " ")
        .replace(/<[^>]{1,100}>/g, " ");
      const capsText = humanText.replace(/\b\p{Lu}{2,4}\b/gu, " ");
      const caps = capsText.match(/\p{Lu}/gu)?.length ?? 0;
      const letters = capsText.match(/\p{L}/gu)?.length ?? 0;
      const emoji =
        raw.match(/<a?:\w+:\d+>|\p{Extended_Pictographic}/gu)?.length ?? 0;
      const repeat = new RegExp(
        "(\\S)\\1{" + (policy.spam.repeat - 1) + ",}",
        "u",
      );
      if (
        flood ||
        repeat.test(normalize(humanText)) ||
        (text.match(/\n/g)?.length ?? 0) >= policy.spam.lines ||
        emoji >= policy.spam.emoji ||
        (caps >= policy.spam.caps && caps / letters >= 0.85)
      )
        emit();
    }
  }
  return { matches, exemptions, language, text };
}
