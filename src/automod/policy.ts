import { z } from "zod";

export const categories = [
  "words",
  "language",
  "spam",
  "links",
  "mentions",
] as const;
export type Category = (typeof categories)[number];
export const actions = [
  "log",
  "channel",
  "dm",
  "delete",
  "warn",
  "delete-warn",
  "timeout",
  "delete-timeout",
  "review",
] as const;
export type Action = (typeof actions)[number];
export const modes = ["disabled", "monitor", "active"] as const;
const id = z.string().regex(/^[1-9]\d{16,19}$/);
const ids = z.array(id).max(100);
const integer = (min: number, max: number) =>
  z.number().int().min(min).max(max);
const terms = z.array(z.string().trim().min(1).max(80)).max(200);
const domains = z
  .array(
    z
      .string()
      .toLowerCase()
      .regex(
        /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9][a-z0-9-]{0,62}$/,
      ),
  )
  .max(100);
const languages = z.enum(["en", "ru", "az"]);
const rule = z.strictObject({
  enabled: z.boolean(),
  severity: integer(1, 5),
  action: z.enum(actions),
  seconds: integer(1, 2419200),
});
export const exemption = z.strictObject({
  users: ids,
  roles: ids,
  channels: ids,
  categories: ids,
  terms,
});
export const entry = z.strictObject({
  term: z
    .string()
    .trim()
    .min(2)
    .max(80)
    .regex(/^[^\p{Cc}\p{Cf}]*[\p{L}\p{N}][^\p{Cc}\p{Cf}]*$/u),
  language: languages,
  kind: z.enum([
    "profanity",
    "insult",
    "harassment",
    "discrimination",
    "explicit",
    "custom",
  ]),
  enabled: z.boolean(),
  severity: integer(1, 5),
});
const escalation = z.strictObject({
  category: z.enum(categories).optional(),
  severity: integer(1, 5).optional(),
  days: integer(1, 90),
  steps: z
    .array(
      z.strictObject({
        count: integer(1, 100),
        action: z.enum(actions),
        seconds: integer(1, 2419200),
      }),
    )
    .min(1)
    .max(20),
});
export const sections = {
  rules: z.strictObject({
    words: rule,
    language: rule,
    spam: rule,
    links: rule,
    mentions: rule,
  }),
  words: z
    .array(entry)
    .max(500)
    .refine(
      (words) =>
        new Set(
          words.map(
            (word) =>
              word.language + ":" + word.term.normalize("NFKC").toLowerCase(),
          ),
        ).size === words.length,
    ),
  language: z.strictObject({
    channels: z
      .record(id, languages)
      .refine((value) => Object.keys(value).length <= 100),
    minimum: integer(12, 200),
    confidence: z.number().min(0.75).max(1),
    gaming: terms,
  }),
  spam: z.strictObject({
    window: integer(2, 120),
    messages: integer(2, 30),
    identical: integer(2, 30),
    similar: integer(2, 30),
    repeat: integer(5, 100),
    lines: integer(3, 100),
    links: integer(2, 30),
    emoji: integer(3, 100),
    caps: integer(10, 100),
  }),
  links: z.strictObject({
    allow: domains,
    block: domains,
    invites: z.array(z.string().regex(/^[\w-]{2,64}$/)).max(100),
    blockInvites: z.boolean(),
    allowOnly: z.boolean(),
    suspicious: z.boolean(),
    destinations: z
      .array(
        z
          .string()
          .url()
          .max(200)
          .refine((url) => /^https?:\/\//i.test(url)),
      )
      .max(100),
  }),
  mentions: z.strictObject({
    users: integer(1, 100),
    roles: integer(1, 100),
    everyone: z.boolean(),
    here: z.boolean(),
  }),
  punishment: z.array(escalation).max(20),
  channels: z.strictObject({ include: ids, exclude: ids }),
  exemptions: z.strictObject({
    global: exemption,
    words: exemption.optional(),
    language: exemption.optional(),
    spam: exemption.optional(),
    links: exemption.optional(),
    mentions: exemption.optional(),
  }),
  settings: z.strictObject({
    aggressive: z.boolean(),
    aggressiveReview: z.boolean(),
    evidenceDays: integer(0, 30),
    reminderUserSeconds: integer(10, 3600),
    reminderChannelSeconds: integer(10, 3600),
    reminderUsers: z
      .record(id, integer(10, 3600))
      .refine((list) => Object.keys(list).length <= 100)
      .optional(),
    reminderChannels: z
      .record(id, integer(10, 3600))
      .refine((list) => Object.keys(list).length <= 100)
      .optional(),
    reminderText: z
      .strictObject({
        en: z.string().trim().min(1).max(240).optional(),
        ru: z.string().trim().min(1).max(240).optional(),
        az: z.string().trim().min(1).max(240).optional(),
      })
      .optional(),
    reminderDeleteSeconds: integer(0, 300),
  }),
};
export const policySchema = z.strictObject({
  mode: z.enum(modes),
  ...sections,
});
export type Policy = z.infer<typeof policySchema>;
export type Entry = z.infer<typeof entry>;
export const dictionaryVersion = 1;
const starter: Entry[] = [
  ...["fuck", "fucking", "motherfucker", "piece of shit"].map(
    (term): Entry => ({
      term,
      language: "en",
      kind: "profanity",
      enabled: true,
      severity: 2,
    }),
  ),
  ...["блядь", "блять", "сука", "хуй", "пизда", "мудак", "иди нахуй"].map(
    (term): Entry => ({
      term,
      language: "ru",
      kind: "profanity",
      enabled: true,
      severity: 2,
    }),
  ),
];
const passive = {
  enabled: false,
  severity: 2,
  action: "log",
  seconds: 300,
} as const;
export const defaults: Policy = {
  mode: "disabled",
  rules: {
    words: passive,
    language: { ...passive, action: "channel", severity: 1 },
    spam: passive,
    links: passive,
    mentions: passive,
  },
  words: starter,
  language: {
    channels: {},
    minimum: 24,
    confidence: 0.8,
    gaming: [
      "gg",
      "gl",
      "hf",
      "tcw",
      "xp",
      "bp",
      "railgun",
      "hornet",
      "wasp",
      "titan",
      "wp",
      "lol",
    ],
  },
  spam: {
    window: 12,
    messages: 8,
    identical: 4,
    similar: 5,
    repeat: 14,
    lines: 12,
    links: 4,
    emoji: 15,
    caps: 30,
  },
  links: {
    allow: [],
    block: [],
    invites: [],
    blockInvites: false,
    allowOnly: false,
    suspicious: false,
    destinations: [],
  },
  mentions: { users: 6, roles: 4, everyone: false, here: false },
  punishment: [],
  channels: { include: [], exclude: [] },
  exemptions: {
    global: { users: [], roles: [], channels: [], categories: [], terms: [] },
  },
  settings: {
    aggressive: true,
    aggressiveReview: true,
    evidenceDays: 0,
    reminderUserSeconds: 60,
    reminderChannelSeconds: 20,
    reminderUsers: {},
    reminderChannels: {},
    reminderDeleteSeconds: 0,
  },
};

export const starterPunishment: Policy["punishment"] = [
  {
    days: 30,
    steps: [
      { count: 1, action: "delete-warn", seconds: 300 },
      { count: 2, action: "timeout", seconds: 300 },
      { count: 3, action: "timeout", seconds: 1800 },
      { count: 4, action: "timeout", seconds: 86400 },
      { count: 5, action: "review", seconds: 300 },
    ],
  },
];

const priority: Record<Action, number> = {
  log: 0,
  review: 1,
  channel: 2,
  dm: 3,
  delete: 4,
  warn: 5,
  "delete-warn": 6,
  timeout: 7,
  "delete-timeout": 8,
};
export function chooseAction<T extends { action: Action; severity: number }>(
  matches: readonly T[],
) {
  return [...matches].sort(
    (a, b) =>
      priority[b.action] - priority[a.action] || b.severity - a.severity,
  )[0];
}
