-- Campañas de recontacto: resultado por persona y oportunidades recontactadas.
ALTER TABLE "leads" ADD COLUMN IF NOT EXISTS "reengaged_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "leads" ADD COLUMN IF NOT EXISTS "reengaged_campaign_id" uuid REFERENCES "outreach_campaigns"("id") ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE "outreach_recipients" ADD COLUMN IF NOT EXISTS "response" text;--> statement-breakpoint
ALTER TABLE "outreach_recipients" ADD COLUMN IF NOT EXISTS "responded_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "outreach_recipients" ADD COLUMN IF NOT EXISTS "response_by_id" uuid REFERENCES "users"("id") ON DELETE SET NULL;
