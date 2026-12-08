CREATE TABLE "prime_manager"."platform_staff" (
	"guild_id" text NOT NULL,
	"user_id" text NOT NULL,
	"role_id" uuid,
	"title" text DEFAULT 'Staff' NOT NULL,
	"status" text DEFAULT 'invited' NOT NULL,
	"web" boolean DEFAULT false NOT NULL,
	"bot" boolean DEFAULT false NOT NULL,
	"expires_at" timestamp with time zone,
	"invited_by" text NOT NULL,
	"note" text DEFAULT '' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"first_login_at" timestamp with time zone,
	"last_login_at" timestamp with time zone,
	CONSTRAINT "platform_staff_guild_id_user_id_pk" PRIMARY KEY("guild_id","user_id"),
	CONSTRAINT "platform_staff_status" CHECK ("prime_manager"."platform_staff"."status" in ('invited','active','suspended','revoked'))
);
--> statement-breakpoint
CREATE TABLE "prime_manager"."platform_staff_roles" (
	"guild_id" text NOT NULL,
	"id" uuid DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"color" text DEFAULT '#a99bff' NOT NULL,
	"grants" jsonb DEFAULT '[]'::jsonb NOT NULL,
	CONSTRAINT "platform_staff_roles_guild_id_id_pk" PRIMARY KEY("guild_id","id")
);
--> statement-breakpoint
ALTER TABLE "prime_manager"."platform_staff" ADD CONSTRAINT "platform_staff_guild_id_guild_settings_guild_id_fk" FOREIGN KEY ("guild_id") REFERENCES "prime_manager"."guild_settings"("guild_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prime_manager"."platform_staff" ADD CONSTRAINT "platform_staff_guild_id_role_id_platform_staff_roles_guild_id_id_fk" FOREIGN KEY ("guild_id","role_id") REFERENCES "prime_manager"."platform_staff_roles"("guild_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prime_manager"."platform_staff_roles" ADD CONSTRAINT "platform_staff_roles_guild_id_guild_settings_guild_id_fk" FOREIGN KEY ("guild_id") REFERENCES "prime_manager"."guild_settings"("guild_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "platform_staff_role" ON "prime_manager"."platform_staff" USING btree ("guild_id","role_id");