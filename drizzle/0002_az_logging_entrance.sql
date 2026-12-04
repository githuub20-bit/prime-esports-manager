CREATE TABLE "prime_manager"."entrance_messages" (
	"guild_id" text NOT NULL,
	"slot" text NOT NULL,
	"channel_id" text NOT NULL,
	"message_id" text,
	"state" text NOT NULL,
	"marker" text NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "entrance_messages_guild_id_slot_pk" PRIMARY KEY("guild_id","slot"),
	CONSTRAINT "entrance_message_slot" CHECK ("prime_manager"."entrance_messages"."slot" in ('entrance','verification')),
	CONSTRAINT "entrance_message_state" CHECK ("prime_manager"."entrance_messages"."state" in ('sending','ready','uncertain'))
);
--> statement-breakpoint
CREATE TABLE "prime_manager"."entrance_settings" (
	"guild_id" text PRIMARY KEY NOT NULL,
	"config" jsonb DEFAULT '{}'::jsonb NOT NULL
);
--> statement-breakpoint
CREATE TABLE "prime_manager"."gateway_logs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"guild_id" text NOT NULL,
	"event_key" text NOT NULL,
	"category" text NOT NULL,
	"action" text NOT NULL,
	"actor_id" text,
	"target_id" text,
	"before" jsonb,
	"after" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"retain_until" timestamp with time zone NOT NULL,
	"delivery" text DEFAULT 'queued' NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"next_attempt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "prime_manager"."logging_policies" (
	"guild_id" text NOT NULL,
	"category" text NOT NULL,
	"enabled" boolean NOT NULL,
	"retention_days" integer DEFAULT 30 NOT NULL,
	"language" text DEFAULT 'en' NOT NULL,
	CONSTRAINT "logging_policies_guild_id_category_pk" PRIMARY KEY("guild_id","category"),
	CONSTRAINT "logging_retention_range" CHECK ("prime_manager"."logging_policies"."retention_days" between 1 and 90),
	CONSTRAINT "logging_locale" CHECK ("prime_manager"."logging_policies"."language" in ('en','ru','az'))
);
--> statement-breakpoint
ALTER TABLE "prime_manager"."language_preferences" DROP CONSTRAINT "language_preferences_supported_language";--> statement-breakpoint
ALTER TABLE "prime_manager"."entrance_messages" ADD CONSTRAINT "entrance_messages_guild_id_guild_settings_guild_id_fk" FOREIGN KEY ("guild_id") REFERENCES "prime_manager"."guild_settings"("guild_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prime_manager"."entrance_settings" ADD CONSTRAINT "entrance_settings_guild_id_guild_settings_guild_id_fk" FOREIGN KEY ("guild_id") REFERENCES "prime_manager"."guild_settings"("guild_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prime_manager"."gateway_logs" ADD CONSTRAINT "gateway_logs_guild_id_guild_settings_guild_id_fk" FOREIGN KEY ("guild_id") REFERENCES "prime_manager"."guild_settings"("guild_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prime_manager"."logging_policies" ADD CONSTRAINT "logging_policies_guild_id_guild_settings_guild_id_fk" FOREIGN KEY ("guild_id") REFERENCES "prime_manager"."guild_settings"("guild_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "entrance_message_identity" ON "prime_manager"."entrance_messages" USING btree ("guild_id","message_id");--> statement-breakpoint
CREATE UNIQUE INDEX "gateway_logs_event" ON "prime_manager"."gateway_logs" USING btree ("guild_id","event_key");--> statement-breakpoint
CREATE INDEX "gateway_logs_delivery" ON "prime_manager"."gateway_logs" USING btree ("guild_id","delivery","next_attempt");--> statement-breakpoint
CREATE INDEX "gateway_logs_retention" ON "prime_manager"."gateway_logs" USING btree ("guild_id","retain_until");--> statement-breakpoint
ALTER TABLE "prime_manager"."language_preferences" ADD CONSTRAINT "language_preferences_supported_language" CHECK ("prime_manager"."language_preferences"."language" in ('en', 'ru', 'az'));