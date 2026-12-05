import type { Attachment } from "discord.js";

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
  const url = new URL(attachment.url);
  if (
    attachment.size > maxStudioImage ||
    attachment.size < 16 ||
    !attachment.width ||
    !attachment.height ||
    attachment.width > 4096 ||
    attachment.height > 4096 ||
    !["image/png", "image/jpeg", "image/webp"].includes(
      attachment.contentType ?? "",
    ) ||
    url.origin !== "https://cdn.discordapp.com" ||
    url.username ||
    url.password ||
    !url.pathname.startsWith("/attachments/")
  )
    return undefined;
  const response = await fetch(url, {
    redirect: "error",
    signal: AbortSignal.timeout(5000),
  });
  if (!response.ok || !response.body) return undefined;
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > attachment.size || size > maxStudioImage) {
        await reader.cancel();
        return undefined;
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  if (size !== attachment.size) return undefined;
  const bytes = Buffer.concat(chunks, size);
  const extension = studioImageExtension(bytes);
  if (
    !extension ||
    attachment.contentType !==
      (extension === "jpg" ? "image/jpeg" : "image/" + extension)
  )
    return undefined;
  return bytes.toString("base64");
}
