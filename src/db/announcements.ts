import {
  index,
  jsonb,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { prime } from "./schema.js";
import { guildSettings } from "./management.js";
import type { AnnouncementDraft } from "../announcements/draft.js";

const guild = () =>
  text("guild_id")
    .notNull()
    .references(() => guildSettings.guildId);
const date = (name: string) => timestamp(name, { withTimezone: true });

export const announcementSettings = prime.table("announcement_settings", {
  guildId: guild().primaryKey(),
  channels: jsonb().$type<string[]>().notNull(),
});

export const announcementTemplates = prime.table(
  "announcement_templates",
  {
    id: uuid().defaultRandom().primaryKey(),
    guildId: guild(),
    name: text().notNull(),
    draft: jsonb().$type<AnnouncementDraft>().notNull(),
    updatedAt: date("updated_at").notNull().defaultNow(),
  },
  (t) => [index("announcement_templates_guild").on(t.guildId, t.name)],
);

export const announcementMessages = prime.table(
  "announcement_messages",
  {
    id: uuid().primaryKey(),
    guildId: guild(),
    channelId: text("channel_id").notNull(),
    messageId: text("message_id"),
    actorId: text("actor_id").notNull(),
    draft: jsonb().$type<AnnouncementDraft>().notNull(),
    status: text().notNull(),
    createdAt: date("created_at").notNull().defaultNow(),
    publishedAt: date("published_at"),
    editedAt: date("edited_at"),
    editorId: text("editor_id"),
    deletedAt: date("deleted_at"),
    deleterId: text("deleter_id"),
    revision: text().notNull(),
  },
  (t) => [
    uniqueIndex("announcement_discord_identity").on(t.guildId, t.messageId),
    index("announcement_history").on(t.guildId, t.createdAt, t.id),
  ],
);
