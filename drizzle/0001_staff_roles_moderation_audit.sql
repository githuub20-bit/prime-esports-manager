CREATE TABLE "prime_manager"."temporary_assignments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"guild_id" text NOT NULL,
	"user_id" text NOT NULL,
	"role_id" text NOT NULL,
	"actor_id" text NOT NULL,
	"reason" text NOT NULL,
	"status" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"starts_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"retry_at" timestamp with time zone,
	"retries" integer DEFAULT 0 NOT NULL,
	"revoked_by" text,
	"revocation_reason" text,
	"revoked_at" timestamp with time zone,
	"result" text
);
--> statement-breakpoint
CREATE TABLE "prime_manager"."audit_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"guild_id" text NOT NULL,
	"actor_id" text NOT NULL,
	"target_id" text,
	"action" text NOT NULL,
	"reason" text,
	"outcome" text NOT NULL,
	"reference_id" uuid,
	"correlation_id" text,
	"state" jsonb,
	"category" text NOT NULL,
	"delivery" text DEFAULT 'pending' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "prime_manager"."guild_settings" (
	"guild_id" text PRIMARY KEY NOT NULL,
	"next_case" bigint DEFAULT 1 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "prime_manager"."log_destinations" (
	"guild_id" text NOT NULL,
	"category" text NOT NULL,
	"channel_id" text NOT NULL,
	CONSTRAINT "log_destinations_guild_id_category_pk" PRIMARY KEY("guild_id","category")
);
--> statement-breakpoint
CREATE TABLE "prime_manager"."management_operations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"interaction_id" text NOT NULL,
	"guild_id" text NOT NULL,
	"actor_id" text NOT NULL,
	"target_id" text NOT NULL,
	"kind" text NOT NULL,
	"reason" text NOT NULL,
	"status" text NOT NULL,
	"case_number" bigint,
	"subject" text,
	"data" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"result" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "prime_manager"."role_policies" (
	"guild_id" text NOT NULL,
	"role_id" text NOT NULL,
	"assignable" boolean NOT NULL,
	"protected" boolean NOT NULL,
	CONSTRAINT "role_policies_guild_id_role_id_pk" PRIMARY KEY("guild_id","role_id")
);
--> statement-breakpoint
CREATE TABLE "prime_manager"."staff_policies" (
	"guild_id" text NOT NULL,
	"role_id" text NOT NULL,
	"capability" text NOT NULL,
	"allowed" boolean NOT NULL,
	CONSTRAINT "staff_policies_guild_id_role_id_capability_pk" PRIMARY KEY("guild_id","role_id","capability")
);
--> statement-breakpoint
ALTER TABLE "prime_manager"."temporary_assignments" ADD CONSTRAINT "temporary_assignments_guild_id_guild_settings_guild_id_fk" FOREIGN KEY ("guild_id") REFERENCES "prime_manager"."guild_settings"("guild_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prime_manager"."audit_events" ADD CONSTRAINT "audit_events_guild_id_guild_settings_guild_id_fk" FOREIGN KEY ("guild_id") REFERENCES "prime_manager"."guild_settings"("guild_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prime_manager"."log_destinations" ADD CONSTRAINT "log_destinations_guild_id_guild_settings_guild_id_fk" FOREIGN KEY ("guild_id") REFERENCES "prime_manager"."guild_settings"("guild_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prime_manager"."management_operations" ADD CONSTRAINT "management_operations_guild_id_guild_settings_guild_id_fk" FOREIGN KEY ("guild_id") REFERENCES "prime_manager"."guild_settings"("guild_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prime_manager"."role_policies" ADD CONSTRAINT "role_policies_guild_id_guild_settings_guild_id_fk" FOREIGN KEY ("guild_id") REFERENCES "prime_manager"."guild_settings"("guild_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prime_manager"."staff_policies" ADD CONSTRAINT "staff_policies_guild_id_guild_settings_guild_id_fk" FOREIGN KEY ("guild_id") REFERENCES "prime_manager"."guild_settings"("guild_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "temporary_owned_role" ON "prime_manager"."temporary_assignments" USING btree ("guild_id","user_id","role_id") WHERE status in ('pending','active','processing','uncertain');--> statement-breakpoint
CREATE INDEX "temporary_due" ON "prime_manager"."temporary_assignments" USING btree ("guild_id","status","expires_at","retry_at");--> statement-breakpoint
CREATE INDEX "audit_guild_created" ON "prime_manager"."audit_events" USING btree ("guild_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "operations_interaction" ON "prime_manager"."management_operations" USING btree ("guild_id","interaction_id");--> statement-breakpoint
CREATE UNIQUE INDEX "operations_case" ON "prime_manager"."management_operations" USING btree ("guild_id","case_number");--> statement-breakpoint
CREATE INDEX "operations_history" ON "prime_manager"."management_operations" USING btree ("guild_id","target_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "operations_running_subject" ON "prime_manager"."management_operations" USING btree ("guild_id","subject") WHERE status in ('running', 'uncertain') and subject is not null;