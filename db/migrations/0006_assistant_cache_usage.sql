ALTER TABLE "ai_reports" ADD COLUMN "cache_creation_input_tokens" integer;--> statement-breakpoint
ALTER TABLE "ai_reports" ADD COLUMN "cache_read_input_tokens" integer;--> statement-breakpoint
ALTER TABLE "ai_reports" ADD COLUMN "estimated_cost_micro_usd" integer;--> statement-breakpoint
ALTER TABLE "assistant_requests" ADD COLUMN "cache_creation_input_tokens" integer;--> statement-breakpoint
ALTER TABLE "assistant_requests" ADD COLUMN "cache_read_input_tokens" integer;--> statement-breakpoint
ALTER TABLE "assistant_requests" ADD COLUMN "estimated_cost_micro_usd" integer;--> statement-breakpoint
ALTER TABLE "assistant_requests" ADD COLUMN "model" text;--> statement-breakpoint
ALTER TABLE "assistant_requests" ADD COLUMN "route" text;