CREATE TABLE "prime_manager"."automod_policies" (
	"guild_id" text PRIMARY KEY NOT NULL,
	"revision" integer DEFAULT 1 NOT NULL,
	"policy" jsonb NOT NULL
);
--> statement-breakpoint
CREATE TABLE "prime_manager"."automod_incidents" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"guild_id" text NOT NULL,
	"message_id" text NOT NULL,
	"channel_id" text NOT NULL,
	"user_id" text NOT NULL,
	"matches" jsonb NOT NULL,
	"severity" integer NOT NULL,
	"action" text NOT NULL,
	"status" text NOT NULL,
	"review" text DEFAULT 'pending' NOT NULL,
	"point" boolean NOT NULL,
	"deleted" boolean DEFAULT false NOT NULL,
	"warned" boolean DEFAULT false NOT NULL,
	"timed_out" boolean DEFAULT false NOT NULL,
	"operation_id" uuid,
	"case_number" text,
	"evidence" text,
	"evidence_until" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "prime_manager"."automod_policies" ADD CONSTRAINT "automod_policies_guild_id_guild_settings_guild_id_fk" FOREIGN KEY ("guild_id") REFERENCES "prime_manager"."guild_settings"("guild_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prime_manager"."automod_incidents" ADD CONSTRAINT "automod_incidents_guild_id_guild_settings_guild_id_fk" FOREIGN KEY ("guild_id") REFERENCES "prime_manager"."guild_settings"("guild_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "automod_message" ON "prime_manager"."automod_incidents" USING btree ("guild_id","message_id");--> statement-breakpoint
CREATE INDEX "automod_history" ON "prime_manager"."automod_incidents" USING btree ("guild_id","created_at");--> statement-breakpoint
CREATE INDEX "automod_player_history" ON "prime_manager"."automod_incidents" USING btree ("guild_id","user_id","created_at");--> statement-breakpoint
CREATE INDEX "automod_evidence" ON "prime_manager"."automod_incidents" USING btree ("guild_id","evidence_until");