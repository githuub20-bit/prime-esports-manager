ALTER TABLE "prime_manager"."audit_events" ADD COLUMN "delivery_attempts" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "prime_manager"."audit_events" ADD COLUMN "next_delivery_at" timestamp with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
CREATE INDEX "audit_pending_delivery" ON "prime_manager"."audit_events" USING btree ("guild_id","delivery","next_delivery_at");