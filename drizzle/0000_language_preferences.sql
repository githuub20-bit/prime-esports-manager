CREATE SCHEMA "prime_manager";
--> statement-breakpoint
CREATE TABLE "prime_manager"."language_preferences" (
	"guild_id" text NOT NULL,
	"user_id" text NOT NULL,
	"language" text NOT NULL,
	CONSTRAINT "language_preferences_guild_id_user_id_pk" PRIMARY KEY("guild_id","user_id"),
	CONSTRAINT "language_preferences_supported_language" CHECK ("prime_manager"."language_preferences"."language" in ('en', 'ru'))
);
