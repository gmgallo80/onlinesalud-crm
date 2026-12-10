-- Rebrand ON BROKER → Opciones de Salud in data created by the setup scripts and the app.
UPDATE "organizations" SET "name" = 'Opciones de Salud', "updated_at" = now() WHERE "name" = 'ON BROKER';--> statement-breakpoint
UPDATE "email_templates" SET "subject" = replace("subject", 'ON BROKER', 'Opciones de Salud'), "body" = replace("body", 'ON BROKER', 'Opciones de Salud') WHERE "subject" LIKE '%ON BROKER%' OR "body" LIKE '%ON BROKER%';--> statement-breakpoint
UPDATE "knowledge_documents" SET "title" = replace("title", 'ON BROKER', 'Opciones de Salud'), "body" = replace("body", 'ON BROKER', 'Opciones de Salud') WHERE "status" = 'DRAFT' AND ("title" LIKE '%ON BROKER%' OR "body" LIKE '%ON BROKER%');--> statement-breakpoint
UPDATE "settings" SET "value" = replace("value"::text, 'ON BROKER', 'Opciones de Salud')::jsonb, "updated_at" = now() WHERE "value"::text LIKE '%ON BROKER%';
