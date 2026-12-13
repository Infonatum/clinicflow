CREATE TABLE "ai_reports" (
	"id" text PRIMARY KEY NOT NULL,
	"clinic_id" text NOT NULL,
	"month" text NOT NULL,
	"locale" text NOT NULL,
	"period_end" date NOT NULL,
	"report" jsonb NOT NULL,
	"tool_calls" jsonb NOT NULL,
	"model" text NOT NULL,
	"mock" boolean DEFAULT false NOT NULL,
	"trigger" text NOT NULL,
	"created_by" text,
	"input_tokens" integer,
	"output_tokens" integer,
	"latency_ms" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ai_reports_month_format" CHECK ("ai_reports"."month" ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
	CONSTRAINT "ai_reports_locale" CHECK ("ai_reports"."locale" IN ('en', 'pt')),
	CONSTRAINT "ai_reports_trigger" CHECK ("ai_reports"."trigger" IN ('cron', 'manual'))
);
--> statement-breakpoint
ALTER TABLE "ai_reports" ADD CONSTRAINT "ai_reports_clinic_id_clinics_id_fk" FOREIGN KEY ("clinic_id") REFERENCES "public"."clinics"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_reports" ADD CONSTRAINT "ai_reports_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "ai_reports_clinic_month_locale_uq" ON "ai_reports" USING btree ("clinic_id","month","locale");