CREATE TYPE "public"."reminder_status" AS ENUM('draft', 'sent', 'dismissed');--> statement-breakpoint
CREATE TABLE "collection_reminders" (
	"id" text PRIMARY KEY NOT NULL,
	"clinic_id" text NOT NULL,
	"patient_id" text NOT NULL,
	"overdue_cents" integer NOT NULL,
	"charge_count" integer NOT NULL,
	"oldest_due_date" date NOT NULL,
	"message" text NOT NULL,
	"draft_message" text NOT NULL,
	"status" "reminder_status" DEFAULT 'draft' NOT NULL,
	"model" text NOT NULL,
	"mock" boolean DEFAULT false NOT NULL,
	"created_by" text,
	"decided_by" text,
	"decided_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "reminders_overdue_range" CHECK ("collection_reminders"."overdue_cents" > 0 AND "collection_reminders"."overdue_cents" <= 100000000),
	CONSTRAINT "reminders_charge_count_positive" CHECK ("collection_reminders"."charge_count" > 0),
	CONSTRAINT "reminders_message_length" CHECK (char_length("collection_reminders"."message") BETWEEN 1 AND 2000),
	CONSTRAINT "reminders_draft_message_length" CHECK (char_length("collection_reminders"."draft_message") BETWEEN 1 AND 2000),
	CONSTRAINT "reminders_decided" CHECK (("collection_reminders"."status" = 'draft') = ("collection_reminders"."decided_at" IS NULL))
);
--> statement-breakpoint
ALTER TABLE "collection_reminders" ADD CONSTRAINT "collection_reminders_clinic_id_clinics_id_fk" FOREIGN KEY ("clinic_id") REFERENCES "public"."clinics"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "collection_reminders" ADD CONSTRAINT "collection_reminders_patient_id_patients_id_fk" FOREIGN KEY ("patient_id") REFERENCES "public"."patients"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "collection_reminders" ADD CONSTRAINT "collection_reminders_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "collection_reminders" ADD CONSTRAINT "collection_reminders_decided_by_user_id_fk" FOREIGN KEY ("decided_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "reminders_clinic_status_idx" ON "collection_reminders" USING btree ("clinic_id","status","created_at");--> statement-breakpoint
CREATE INDEX "reminders_clinic_patient_idx" ON "collection_reminders" USING btree ("clinic_id","patient_id");