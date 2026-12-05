import { escapeMarkdown } from "discord.js";
import { presets, type AnnouncementDraft } from "./draft.js";

export function moveItem<T>(items: T[], from: number, to: number) {
  if (from !== to) items.splice(to, 0, items.splice(from, 1)[0]!);
}

export function channelMention(id: string) {
  if (!/^[1-9]\d{16,19}$/.test(id)) throw new Error("Invalid channel ID");
  return "<#" + id + ">";
}

export function panelLink(label: string, destination: string) {
  if (!label.trim() || /[\r\n]/.test(label)) return undefined;
  try {
    const url = new URL(destination);
    if (
      !/^https:\/\//i.test(destination) ||
      /[\s\\]/.test(destination) ||
      url.protocol !== "https:" ||
      url.username ||
      url.password
    )
      return undefined;
    const href = url.href.replaceAll("(", "%28").replaceAll(")", "%29");
    return (
      "[" +
      escapeMarkdown(label).replaceAll("[", "\\[").replaceAll("]", "\\]") +
      "](" +
      href +
      ")"
    );
  } catch {
    return undefined;
  }
}

export function panelEntries(value: string) {
  return value === "—" ? [] : value.split("\n").filter(Boolean);
}

export function parsePanelEntry(value: string) {
  const link = /^• \[((?:\\.|[^\]])+)\]\((https:.+)\)$/.exec(value);
  if (link) return { name: link[1]!.replace(/\\(.)/g, "$1"), url: link[2]! };
  const channel = /^• <#(\d{17,20})>(?: · (.*))?$/.exec(value);
  if (channel) {
    const [english, russian] = (channel[2] ?? "").split(" | ");
    return { channelId: channel[1]!, english, russian };
  }
  return {};
}

export function panelStarter(kind: "directory" | "links"): AnnouncementDraft {
  const directory = kind === "directory";
  return {
    type: "embed",
    panelKind: kind,
    content: "",
    title: directory ? "Channels | Каналы" : "Links | Ссылки",
    color: presets.purple,
    fields: (directory
      ? ["━━ PRIME TANKI ESPORTS ━━", "━━ PLAYERS | ИГРОКИ ━━"]
      : ["Prime eSports", "Additionally | Дополнительно"]
    ).map((name) => ({ name, value: "—", inline: !directory })),
  };
}
