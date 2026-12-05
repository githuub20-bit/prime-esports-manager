import type { Attachment } from "discord.js";

export async function readDiscordAttachment(
  attachment: Pick<Attachment, "url" | "size">,
  limit: number,
) {
  const url = new URL(attachment.url);
  if (
    attachment.size > limit ||
    attachment.size < 1 ||
    url.origin !== "https://cdn.discordapp.com" ||
    url.username ||
    url.password ||
    !/^\/attachments\/\d+\/\d+\//.test(url.pathname)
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
      if (size > attachment.size || size > limit) {
        await reader.cancel();
        return undefined;
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  if (size === attachment.size) return Buffer.concat(chunks, size);
}
