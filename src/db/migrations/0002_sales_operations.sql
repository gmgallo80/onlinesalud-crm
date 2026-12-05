ALTER TABLE "leads" ADD COLUMN "holder_dni" text;--> statement-breakpoint
ALTER TABLE "leads" ADD COLUMN "holder_cuil" text;--> statement-breakpoint
ALTER TABLE "leads" ADD COLUMN "holder_address" text;--> statement-breakpoint
ALTER TABLE "leads" ADD COLUMN "holder_nationality" text;--> statement-breakpoint
ALTER TABLE "leads" ADD COLUMN "holder_marital_status" text;--> statement-breakpoint
ALTER TABLE "leads" ADD COLUMN "holder_birth_date" date;--> statement-breakpoint
ALTER TABLE "leads" ADD COLUMN "holder_sex" text;--> statement-breakpoint
ALTER TABLE "leads" ADD COLUMN "holder_contributions" numeric(14, 2);--> statement-breakpoint
ALTER TABLE "leads" ADD COLUMN "payer_is_holder" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "leads" ADD COLUMN "payer_name" text;--> statement-breakpoint
ALTER TABLE "leads" ADD COLUMN "payer_email" text;--> statement-breakpoint
ALTER TABLE "leads" ADD COLUMN "payer_cuil" text;--> statement-breakpoint
ALTER TABLE "leads" ADD COLUMN "admin_comment" text;--> statement-breakpoint
ALTER TABLE "leads" ADD COLUMN "responded" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "leads" ADD COLUMN "interested" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "leads" ADD COLUMN "first_opened_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "leads" ADD COLUMN "first_action_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "leads" ADD COLUMN "archived_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "leads" ADD COLUMN "archived_reason" text;--> statement-breakpoint
CREATE INDEX "leads_archived_idx" ON "leads" USING btree ("organization_id","archived_at");--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "commission_pct" numeric(5, 2);--> statement-breakpoint
ALTER TABLE "lead_health_notes" ADD COLUMN "weight_kg" numeric(5, 1);--> statement-breakpoint
ALTER TABLE "lead_health_notes" ADD COLUMN "height_cm" integer;--> statement-breakpoint
ALTER TABLE "lead_health_notes" ADD COLUMN "last_menstruation_date" date;--> statement-breakpoint
CREATE TABLE "sales" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"lead_id" uuid NOT NULL,
	"seller_id" uuid,
	"provider_id" uuid,
	"plan_id" uuid,
	"status" text DEFAULT 'NEW' NOT NULL,
	"closed_at" date NOT NULL,
	"effective_from" date,
	"affiliate_number" text,
	"capitas" integer DEFAULT 1 NOT NULL,
	"base_fee" numeric(14, 2),
	"discount_pct" numeric(5, 2),
	"discounted_fee" numeric(14, 2),
	"final_fee" numeric(14, 2),
	"first_installment_paid" text DEFAULT 'UNKNOWN' NOT NULL,
	"commissionable_amount" numeric(14, 2),
	"commission_pct" numeric(5, 2),
	"commission_amount" numeric(14, 2),
	"commission_status" text DEFAULT 'PENDING' NOT NULL,
	"commission_paid_at" date,
	"commission_period" text,
	"liquidated_at" date,
	"liquidated_amount" numeric(14, 2),
	"comment" text,
	"created_by_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "user_activity_days" (
	"user_id" uuid NOT NULL,
	"organization_id" uuid NOT NULL,
	"day" date NOT NULL,
	"first_seen_at" timestamp with time zone NOT NULL,
	"last_seen_at" timestamp with time zone NOT NULL,
	"active_seconds" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "user_activity_days_user_id_day_pk" PRIMARY KEY("user_id","day")
);
--> statement-breakpoint
ALTER TABLE "sales" ADD CONSTRAINT "sales_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sales" ADD CONSTRAINT "sales_lead_id_leads_id_fk" FOREIGN KEY ("lead_id") REFERENCES "public"."leads"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sales" ADD CONSTRAINT "sales_seller_id_users_id_fk" FOREIGN KEY ("seller_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sales" ADD CONSTRAINT "sales_provider_id_health_providers_id_fk" FOREIGN KEY ("provider_id") REFERENCES "public"."health_providers"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sales" ADD CONSTRAINT "sales_plan_id_health_plans_id_fk" FOREIGN KEY ("plan_id") REFERENCES "public"."health_plans"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sales" ADD CONSTRAINT "sales_created_by_id_users_id_fk" FOREIGN KEY ("created_by_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_activity_days" ADD CONSTRAINT "user_activity_days_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_activity_days" ADD CONSTRAINT "user_activity_days_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "sales_lead_uidx" ON "sales" USING btree ("lead_id");--> statement-breakpoint
CREATE INDEX "sales_org_closed_idx" ON "sales" USING btree ("organization_id","closed_at");--> statement-breakpoint
CREATE INDEX "sales_org_seller_idx" ON "sales" USING btree ("organization_id","seller_id");--> statement-breakpoint
CREATE INDEX "user_activity_days_org_day_idx" ON "user_activity_days" USING btree ("organization_id","day");--> statement-breakpoint
-- Existing WON opportunities get their sale row.
INSERT INTO "sales" ("organization_id", "lead_id", "seller_id", "provider_id", "plan_id", "closed_at", "capitas", "final_fee", "commissionable_amount")
SELECT l."organization_id", l."id", l."assigned_to_id", l."quoted_provider_id", l."quoted_plan_id",
       COALESCE(l."enrollment_date", (l."updated_at" AT TIME ZONE 'America/Argentina/Buenos_Aires')::date),
       GREATEST(1, jsonb_array_length(COALESCE(l."family_group", '[]'::jsonb))),
       l."quoted_amount", l."quoted_amount"
FROM "leads" l WHERE l."stage" = 'WON'
ON CONFLICT ("lead_id") DO NOTHING;--> statement-breakpoint
-- Opportunities created before this release count as already opened and actioned.
UPDATE "leads" SET "first_opened_at" = "created_at" WHERE "first_opened_at" IS NULL AND "stage" <> 'NEW';--> statement-breakpoint
UPDATE "leads" SET "first_action_at" = "updated_at" WHERE "first_action_at" IS NULL AND "stage" <> 'NEW';
