import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  EmbedBuilder,
} from "discord.js";
import { z } from "zod";

const https = z
  .string()
  .max(2048)
  .refine((value) => {
    try {
      const url = new URL(value);
      return url.protocol === "https:" && !url.username && !url.password;
    } catch {
      return false;
    }
  });
export const presets: Readonly<Record<string, string>> = {
  blue: "2458B3",
  green: "15856D",
  red: "B73342",
  gold: "C28522",
  purple: "6253AA",
};
const draftSchema = z
  .object({
    type: z.enum(["text", "embed"]),
    content: z.string().max(2000),
    title: z.string().max(256).optional(),
    description: z.string().max(4096).optional(),
    color: z
      .string()
      .regex(/^[0-9a-f]{6}$/i)
      .optional(),
    author: z.string().max(256).optional(),
    authorIcon: https.optional(),
    thumbnail: https.optional(),
    image: https.optional(),
    footer: z.string().max(2048).optional(),
    footerIcon: https.optional(),
    timestamp: z.boolean().optional(),
    fields: z
      .array(
        z.object({
          name: z.string().min(1).max(256),
          value: z.string().min(1).max(1024),
          inline: z.boolean().optional(),
        }),
      )
      .max(25)
      .optional(),
    links: z
      .array(
        z.object({ label: z.string().min(1).max(80), url: https.max(512) }),
      )
      .max(5)
      .optional(),
  })
  .strict();
export type AnnouncementDraft = z.infer<typeof draftSchema>;
export function validateDraftShape(draft: AnnouncementDraft) {
  return draftSchema.safeParse(draft).success;
}

export function validateDraft(draft: AnnouncementDraft) {
  if (!draftSchema.safeParse(draft).success) return false;
  if (draft.type === "text")
    return (
      Boolean(draft.content.trim() || draft.image) &&
      Object.keys(draft).every((key) =>
        ["type", "content", "image"].includes(key),
      )
    );
  if (
    (draft.authorIcon && !draft.author) ||
    (draft.footerIcon && !draft.footer)
  )
    return false;
  const texts = [
    draft.title,
    draft.description,
    draft.author,
    draft.footer,
    ...(draft.fields ?? []).flatMap((f) => [f.name, f.value]),
  ];
  return (
    Boolean(texts.some(Boolean) || draft.thumbnail || draft.image) &&
    texts.reduce((sum, value) => sum + (value?.length ?? 0), 0) <= 6000
  );
}

export function announcementPayload(
  draft: AnnouncementDraft,
  allowMass = false,
  now = new Date(),
) {
  const embeds = [];
  if (draft.type === "embed" || draft.image) {
    const embed = new EmbedBuilder();
    if (draft.title) embed.setTitle(draft.title);
    if (draft.description) embed.setDescription(draft.description);
    if (draft.color) embed.setColor(Number.parseInt(draft.color, 16));
    if (draft.author)
      embed.setAuthor({
        name: draft.author,
        ...(draft.authorIcon ? { iconURL: draft.authorIcon } : {}),
      });
    if (draft.thumbnail) embed.setThumbnail(draft.thumbnail);
    if (draft.image) embed.setImage(draft.image);
    if (draft.footer)
      embed.setFooter({
        text: draft.footer,
        ...(draft.footerIcon ? { iconURL: draft.footerIcon } : {}),
      });
    if (draft.fields?.length)
      embed.addFields(
        draft.fields.map((field) => ({
          ...field,
          inline: field.inline ?? false,
        })),
      );
    if (draft.timestamp) embed.setTimestamp(now);
    embeds.push(embed);
  }
  const components = draft.links?.length
    ? [
        new ActionRowBuilder<ButtonBuilder>().addComponents(
          draft.links.map((link) =>
            new ButtonBuilder()
              .setStyle(ButtonStyle.Link)
              .setLabel(link.label)
              .setURL(link.url),
          ),
        ),
      ]
    : [];
  return {
    content: draft.content,
    embeds,
    components,
    allowedMentions: {
      parse: allowMass ? (["everyone"] as const).slice() : [],
      roles: allowMass
        ? [
            ...new Set(
              [...draft.content.matchAll(/<@&(\d{17,20})>/g)].map(
                (match) => match[1]!,
              ),
            ),
          ]
        : [],
      users: [],
      repliedUser: false,
    },
  };
}

export function publicationId(input: string, guildId: string) {
  if (/^[1-9]\d{16,19}$/.test(input)) return { messageId: input };
  const match =
    /^https:\/\/(?:www\.)?discord\.com\/channels\/([1-9]\d{16,19})\/([1-9]\d{16,19})\/([1-9]\d{16,19})$/.exec(
      input,
    );
  return match?.[1] === guildId && match[2] && match[3]
    ? { channelId: match[2], messageId: match[3] }
    : undefined;
}
