CREATE TABLE "contact_tag_groups" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"name" text NOT NULL,
	"color" text DEFAULT 'slate' NOT NULL,
	"is_exclusive" boolean DEFAULT false NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "contact_tags" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"group_id" uuid NOT NULL,
	"name" text NOT NULL,
	"color" text,
	"is_active" boolean DEFAULT true NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "contact_tag_assignments" (
	"contact_id" uuid NOT NULL,
	"tag_id" uuid NOT NULL,
	"organization_id" uuid NOT NULL,
	"created_by_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "contact_tag_assignments_contact_id_tag_id_pk" PRIMARY KEY("contact_id","tag_id")
);
--> statement-breakpoint
ALTER TABLE "contact_tag_groups" ADD CONSTRAINT "contact_tag_groups_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "contact_tags" ADD CONSTRAINT "contact_tags_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "contact_tags" ADD CONSTRAINT "contact_tags_group_id_contact_tag_groups_id_fk" FOREIGN KEY ("group_id") REFERENCES "public"."contact_tag_groups"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "contact_tag_assignments" ADD CONSTRAINT "contact_tag_assignments_contact_id_contacts_id_fk" FOREIGN KEY ("contact_id") REFERENCES "public"."contacts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "contact_tag_assignments" ADD CONSTRAINT "contact_tag_assignments_tag_id_contact_tags_id_fk" FOREIGN KEY ("tag_id") REFERENCES "public"."contact_tags"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "contact_tag_assignments" ADD CONSTRAINT "contact_tag_assignments_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "contact_tag_assignments" ADD CONSTRAINT "contact_tag_assignments_created_by_id_users_id_fk" FOREIGN KEY ("created_by_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "contact_tag_groups_org_name_uidx" ON "contact_tag_groups" USING btree ("organization_id","name");--> statement-breakpoint
CREATE UNIQUE INDEX "contact_tags_group_name_uidx" ON "contact_tags" USING btree ("group_id","name");--> statement-breakpoint
CREATE INDEX "contact_tags_org_idx" ON "contact_tags" USING btree ("organization_id");--> statement-breakpoint
CREATE INDEX "contact_tag_assignments_tag_idx" ON "contact_tag_assignments" USING btree ("organization_id","tag_id");--> statement-breakpoint
-- Rebrand Online Salud → ON BROKER in data created by the setup scripts.
UPDATE "organizations" SET "name" = 'ON BROKER', "updated_at" = now() WHERE "name" = 'Online Salud';--> statement-breakpoint
UPDATE "email_templates" SET "subject" = replace("subject", 'Online Salud', 'ON BROKER'), "body" = replace("body", 'Online Salud', 'ON BROKER') WHERE "subject" LIKE '%Online Salud%' OR "body" LIKE '%Online Salud%';--> statement-breakpoint
UPDATE "knowledge_documents" SET "title" = replace("title", 'Online Salud', 'ON BROKER'), "body" = replace("body", 'Online Salud', 'ON BROKER') WHERE "status" = 'DRAFT' AND ("title" LIKE '%Online Salud%' OR "body" LIKE '%Online Salud%');
