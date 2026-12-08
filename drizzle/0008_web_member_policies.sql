CREATE TABLE "prime_manager"."web_member_policies" (
	"guild_id" text NOT NULL,
	"user_id" text NOT NULL,
	"capability" text NOT NULL,
	"allowed" boolean NOT NULL,
	CONSTRAINT "web_member_policies_guild_id_user_id_capability_pk" PRIMARY KEY("guild_id","user_id","capability")
);
--> statement-breakpoint
ALTER TABLE "prime_manager"."web_member_policies" ADD CONSTRAINT "web_member_policies_guild_id_guild_settings_guild_id_fk" FOREIGN KEY ("guild_id") REFERENCES "prime_manager"."guild_settings"("guild_id") ON DELETE no action ON UPDATE no action;