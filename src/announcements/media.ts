import type { Attachment } from "discord.js";
import { readDiscordAttachment } from "../discord/attachments.js";

export const maxStudioImage = 256 * 1024;
export const maxEncodedStudioImage = Math.ceil(maxStudioImage / 3) * 4;

export function studioImageExtension(bytes: Buffer) {
  if (bytes.length < 16 || bytes.length > maxStudioImage) return undefined;
  if (bytes.subarray(0, 8).equals(Buffer.from("89504e470d0a1a0a", "hex")))
    return "png";
  if (bytes.subarray(0, 3).equals(Buffer.from("ffd8ff", "hex"))) return "jpg";
  if (
    bytes.toString("ascii", 0, 4) === "RIFF" &&
    bytes.toString("ascii", 8, 12) === "WEBP"
  )
    return "webp";
}

export async function readStudioImage(
  attachment: Pick<
    Attachment,
    "url" | "size" | "width" | "height" | "contentType"
  >,
) {
  if (
    attachment.size > maxStudioImage ||
    attachment.size < 16 ||
    !attachment.width ||
    !attachment.height ||
    attachment.width > 4096 ||
    attachment.height > 4096 ||
    !["image/png", "image/jpeg", "image/webp"].includes(
      attachment.contentType ?? "",
    )
  )
    return undefined;
  const bytes = await readDiscordAttachment(attachment, maxStudioImage);
  if (!bytes) return undefined;
  const extension = studioImageExtension(bytes);
  if (
    !extension ||
    attachment.contentType !==
      (extension === "jpg" ? "image/jpeg" : "image/" + extension)
  )
    return undefined;
  return bytes.toString("base64");
}
