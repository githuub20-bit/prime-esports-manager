CREATE TABLE "prime_manager"."web_auth_records" (
	"key" text PRIMARY KEY NOT NULL,
	"kind" text NOT NULL,
	"value" jsonb NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	CONSTRAINT "web_auth_kind" CHECK ("prime_manager"."web_auth_records"."kind" in ('session', 'challenge'))
);
--> statement-breakpoint
CREATE INDEX "web_auth_expiry" ON "prime_manager"."web_auth_records" USING btree ("kind","expires_at");