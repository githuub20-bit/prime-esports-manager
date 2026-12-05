CREATE TABLE "prime_manager"."verification_registrations" (
	"guild_id" text NOT NULL,
	"user_id" text NOT NULL,
	"nickname" text NOT NULL,
	"username" text,
	"source" text DEFAULT 'self_reported' NOT NULL,
	"official_account_id" text,
	"status" text NOT NULL,
	"joined_at" timestamp with time zone,
	"retry_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "verification_registrations_guild_id_user_id_pk" PRIMARY KEY("guild_id","user_id"),
	CONSTRAINT "verification_registration_status" CHECK ("prime_manager"."verification_registrations"."status" in ('pending','verified','restricted','reset')),
	CONSTRAINT "verification_registration_source" CHECK (("prime_manager"."verification_registrations"."source" = 'self_reported' and "prime_manager"."verification_registrations"."official_account_id" is null) or ("prime_manager"."verification_registrations"."source" = 'official_prime_api' and "prime_manager"."verification_registrations"."official_account_id" is not null)),
	CONSTRAINT "verification_nickname_format" CHECK ("prime_manager"."verification_registrations"."nickname" collate "C" ~ '^[A-Za-z0-9][A-Za-z0-9_.-]{2,14}$')
);
--> statement-breakpoint
CREATE TABLE "prime_manager"."verification_history" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"guild_id" text NOT NULL,
	"user_id" text NOT NULL,
	"actor_id" text NOT NULL,
	"action" text NOT NULL,
	"before" text,
	"nickname" text,
	"reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "prime_manager"."verification_sessions" (
	"guild_id" text NOT NULL,
	"user_id" text NOT NULL,
	"key" text NOT NULL,
	"phase" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "verification_sessions_guild_id_user_id_pk" PRIMARY KEY("guild_id","user_id")
);
--> statement-breakpoint
CREATE TABLE "prime_manager"."verification_settings" (
	"guild_id" text PRIMARY KEY NOT NULL,
	"enabled" boolean DEFAULT true NOT NULL
);
--> statement-breakpoint
ALTER TABLE "prime_manager"."verification_registrations" ADD CONSTRAINT "verification_registrations_guild_id_guild_settings_guild_id_fk" FOREIGN KEY ("guild_id") REFERENCES "prime_manager"."guild_settings"("guild_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prime_manager"."verification_history" ADD CONSTRAINT "verification_history_guild_id_guild_settings_guild_id_fk" FOREIGN KEY ("guild_id") REFERENCES "prime_manager"."guild_settings"("guild_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prime_manager"."verification_sessions" ADD CONSTRAINT "verification_sessions_guild_id_guild_settings_guild_id_fk" FOREIGN KEY ("guild_id") REFERENCES "prime_manager"."guild_settings"("guild_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prime_manager"."verification_settings" ADD CONSTRAINT "verification_settings_guild_id_guild_settings_guild_id_fk" FOREIGN KEY ("guild_id") REFERENCES "prime_manager"."guild_settings"("guild_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "verification_nickname_unique" ON "prime_manager"."verification_registrations" USING btree ("guild_id",lower("nickname" collate "C")) WHERE status <> 'reset';--> statement-breakpoint
CREATE UNIQUE INDEX "verification_official_account_unique" ON "prime_manager"."verification_registrations" USING btree ("guild_id","official_account_id") WHERE status <> 'reset';--> statement-breakpoint
CREATE INDEX "verification_pending" ON "prime_manager"."verification_registrations" USING btree ("guild_id","status","retry_at");--> statement-breakpoint
CREATE INDEX "verification_registered_date" ON "prime_manager"."verification_registrations" USING btree ("guild_id","created_at");--> statement-breakpoint
CREATE INDEX "verification_history_guild" ON "prime_manager"."verification_history" USING btree ("guild_id","created_at");--> statement-breakpoint
CREATE INDEX "verification_history_player" ON "prime_manager"."verification_history" USING btree ("guild_id","user_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "verification_session_key" ON "prime_manager"."verification_sessions" USING btree ("key");--> statement-breakpoint
CREATE INDEX "verification_session_expiry" ON "prime_manager"."verification_sessions" USING btree ("expires_at");