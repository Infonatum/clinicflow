ALTER TABLE "clinics" ADD COLUMN "demo_expires_at" timestamp with time zone;--> statement-breakpoint
CREATE INDEX "clinics_demo_expires_idx" ON "clinics" USING btree ("demo_expires_at");