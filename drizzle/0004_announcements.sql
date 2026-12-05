CREATE TABLE "prime_manager"."announcement_messages" (
	"id" uuid PRIMARY KEY NOT NULL,
	"guild_id" text NOT NULL,
	"channel_id" text NOT NULL,
	"message_id" text,
	"actor_id" text NOT NULL,
	"draft" jsonb NOT NULL,
	"status" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"published_at" timestamp with time zone,
	"edited_at" timestamp with time zone,
	"editor_id" text,
	"deleted_at" timestamp with time zone,
	"deleter_id" text,
	"revision" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "prime_manager"."announcement_settings" (
	"guild_id" text PRIMARY KEY NOT NULL,
	"channels" jsonb NOT NULL
);
--> statement-breakpoint
CREATE TABLE "prime_manager"."announcement_templates" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"guild_id" text NOT NULL,
	"name" text NOT NULL,
	"draft" jsonb NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "prime_manager"."announcement_messages" ADD CONSTRAINT "announcement_messages_guild_id_guild_settings_guild_id_fk" FOREIGN KEY ("guild_id") REFERENCES "prime_manager"."guild_settings"("guild_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prime_manager"."announcement_settings" ADD CONSTRAINT "announcement_settings_guild_id_guild_settings_guild_id_fk" FOREIGN KEY ("guild_id") REFERENCES "prime_manager"."guild_settings"("guild_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prime_manager"."announcement_templates" ADD CONSTRAINT "announcement_templates_guild_id_guild_settings_guild_id_fk" FOREIGN KEY ("guild_id") REFERENCES "prime_manager"."guild_settings"("guild_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "announcement_discord_identity" ON "prime_manager"."announcement_messages" USING btree ("guild_id","message_id");--> statement-breakpoint
CREATE INDEX "announcement_history" ON "prime_manager"."announcement_messages" USING btree ("guild_id","created_at","id");--> statement-breakpoint
CREATE INDEX "announcement_templates_guild" ON "prime_manager"."announcement_templates" USING btree ("guild_id","name");