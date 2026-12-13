CREATE TABLE "clinic_document_chunks" (
	"id" text PRIMARY KEY NOT NULL,
	"document_id" text NOT NULL,
	"clinic_id" text NOT NULL,
	"chunk_index" integer NOT NULL,
	"content" text NOT NULL,
	"embedding" vector(1024) NOT NULL,
	"embedding_model" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "clinic_document_chunks_index" CHECK ("clinic_document_chunks"."chunk_index" >= 0),
	CONSTRAINT "clinic_document_chunks_content_length" CHECK (char_length("clinic_document_chunks"."content") BETWEEN 1 AND 4000),
	CONSTRAINT "clinic_document_chunks_embedding_norm" CHECK (vector_norm("clinic_document_chunks"."embedding") > 0),
	CONSTRAINT "clinic_document_chunks_model_length" CHECK (char_length("clinic_document_chunks"."embedding_model") BETWEEN 1 AND 60)
);
--> statement-breakpoint
CREATE TABLE "clinic_documents" (
	"id" text PRIMARY KEY NOT NULL,
	"clinic_id" text NOT NULL,
	"title" text NOT NULL,
	"locale" text NOT NULL,
	"body" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "clinic_documents_id_clinic_uq" UNIQUE("id","clinic_id"),
	CONSTRAINT "clinic_documents_locale" CHECK ("clinic_documents"."locale" IN ('en', 'pt')),
	CONSTRAINT "clinic_documents_title_length" CHECK (char_length("clinic_documents"."title") BETWEEN 1 AND 120),
	CONSTRAINT "clinic_documents_body_length" CHECK (char_length("clinic_documents"."body") BETWEEN 1 AND 8000)
);
--> statement-breakpoint
ALTER TABLE "clinic_document_chunks" ADD CONSTRAINT "clinic_document_chunks_clinic_id_clinics_id_fk" FOREIGN KEY ("clinic_id") REFERENCES "public"."clinics"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "clinic_document_chunks" ADD CONSTRAINT "clinic_document_chunks_document_fk" FOREIGN KEY ("document_id","clinic_id") REFERENCES "public"."clinic_documents"("id","clinic_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "clinic_documents" ADD CONSTRAINT "clinic_documents_clinic_id_clinics_id_fk" FOREIGN KEY ("clinic_id") REFERENCES "public"."clinics"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "clinic_document_chunks_document_idx_uq" ON "clinic_document_chunks" USING btree ("document_id","chunk_index");--> statement-breakpoint
CREATE INDEX "clinic_document_chunks_clinic_model_idx" ON "clinic_document_chunks" USING btree ("clinic_id","embedding_model");--> statement-breakpoint
CREATE INDEX "clinic_document_chunks_embedding_hnsw" ON "clinic_document_chunks" USING hnsw ("embedding" vector_cosine_ops);--> statement-breakpoint
CREATE INDEX "clinic_documents_clinic_idx" ON "clinic_documents" USING btree ("clinic_id");