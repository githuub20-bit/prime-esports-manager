import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  EmbedBuilder,
} from "discord.js";
import { z } from "zod";
import { maxEncodedStudioImage, studioImageExtension } from "./media.js";

const https = z
  .string()
  .max(2048)
  .refine((value) => {
    try {
      const url = new URL(value);
      return (
        /^https:\/\//i.test(value) &&
        !/[\s\\]/.test(value) &&
        url.protocol === "https:" &&
        !url.username &&
        !url.password
      );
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
  orange: "D96A19",
  gray: "747F8D",
  white: "FFFFFF",
  black: "000000",
};
const unicodeEmoji = new RegExp("^\\p{RGI_Emoji}$", "v");
export function linkEmoji(value: string) {
  if (/^<a?:[\w]{2,32}:[1-9]\d{16,19}>$/.test(value))
    return {
      id: value.slice(value.lastIndexOf(":") + 1, -1),
      animated: value.startsWith("<a:"),
    };
  if (unicodeEmoji.test(value)) return { name: value };
}

export const draftSchema = z
  .object({
    panelKind: z.enum(["directory", "links"]).optional(),
    type: z.enum(["text", "embed"]),
    content: z.string().max(2000),
    titleUrl: https.optional(),
    authorUrl: https.optional(),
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
    uploadedImage: z
      .base64()
      .max(maxEncodedStudioImage)
      .refine((value) =>
        Boolean(studioImageExtension(Buffer.from(value, "base64"))),
      )
      .optional(),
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
        z.object({
          label: z.string().min(1).max(80),
          url: https.max(512),
          emoji: z
            .string()
            .max(100)
            .refine((value) => Boolean(linkEmoji(value)))
            .optional(),
        }),
      )
      .max(5)
      .optional(),
  })
  .strict()
  .refine((draft) => !(draft.image && draft.uploadedImage));
export type AnnouncementDraft = z.infer<typeof draftSchema>;
export function validateDraftShape(draft: AnnouncementDraft) {
  return (
    draftSchema.safeParse(draft).success &&
    [
      draft.title,
      draft.description,
      draft.author,
      draft.footer,
      ...(draft.fields ?? []).flatMap((field) => [field.name, field.value]),
    ].reduce((sum, value) => sum + (value?.length ?? 0), 0) <= 6000
  );
}

export function validateDraft(draft: AnnouncementDraft) {
  if (!validateDraftShape(draft)) return false;
  if (draft.type === "text")
    return (
      Boolean(draft.content.trim() || draft.image || draft.uploadedImage) &&
      Object.keys(draft).every((key) =>
        ["type", "content", "image", "uploadedImage"].includes(key),
      )
    );
  if (
    ((draft.authorIcon || draft.authorUrl) && !draft.author) ||
    (draft.titleUrl && !draft.title) ||
    (draft.footerIcon && !draft.footer)
  )
    return false;
  return Boolean(
    draft.content.trim() || draft.links?.length || hasEmbedContent(draft),
  );
}

function hasEmbedContent(draft: AnnouncementDraft) {
  return Boolean(
    draft.title ||
    draft.description ||
    draft.author ||
    draft.footer ||
    draft.fields?.length ||
    draft.thumbnail ||
    draft.image ||
    draft.uploadedImage,
  );
}

export function announcementPayload(
  draft: AnnouncementDraft,
  allowMass = false,
  now = new Date(),
) {
  const embeds = [];
  const attachment = draft.uploadedImage
    ? Buffer.from(draft.uploadedImage, "base64")
    : undefined;
  const extension = attachment && studioImageExtension(attachment);
  const filename = extension ? "studio-image." + extension : undefined;
  if (hasEmbedContent(draft)) {
    const embed = new EmbedBuilder();
    if (draft.title) embed.setTitle(draft.title);
    if (draft.titleUrl) embed.setURL(draft.titleUrl);
    if (draft.description) embed.setDescription(draft.description);
    if (draft.color) embed.setColor(Number.parseInt(draft.color, 16));
    if (draft.author)
      embed.setAuthor({
        name: draft.author,
        ...(draft.authorUrl ? { url: draft.authorUrl } : {}),
        ...(draft.authorIcon ? { iconURL: draft.authorIcon } : {}),
      });
    if (draft.thumbnail) embed.setThumbnail(draft.thumbnail);
    if (draft.image) embed.setImage(draft.image);
    if (filename) embed.setImage("attachment://" + filename);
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
          draft.links.map((link) => {
            const button = new ButtonBuilder()
              .setStyle(ButtonStyle.Link)
              .setLabel(link.label)
              .setURL(link.url);
            if (link.emoji) button.setEmoji(linkEmoji(link.emoji)!);
            return button;
          }),
        ),
      ]
    : [];
  return {
    content: draft.content,
    ...(filename && attachment
      ? { files: [{ attachment, name: filename }] }
      : {}),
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
