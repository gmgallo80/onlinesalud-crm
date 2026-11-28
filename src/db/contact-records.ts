import { sql } from "drizzle-orm";
import { pgTable, uuid, text, timestamp, date, integer, numeric, boolean, index, uniqueIndex, check, jsonb } from "drizzle-orm/pg-core";
import { contacts, leads, organizations, users } from "./schema";

// Client documents (DNI, recibos de sueldo, formularios de la prepaga…)
// stored with the database, covered by its backups.
// Never include contentBase64 in list queries or RSC payloads.
export const contactDocuments = pgTable("contact_documents", {
  id: uuid("id").primaryKey(),
  organizationId: uuid("organization_id").notNull().references(() => organizations.id),
  contactId: uuid("contact_id").notNull().references(() => contacts.id),
  leadId: uuid("lead_id").references(() => leads.id),
  name: text("name").notNull(),
  category: text("category").notNull(),
  mime: text("mime").notNull(),
  size: integer("size").notNull(),
  contentBase64: text("content_base64").notNull(),
  authorId: uuid("author_id").notNull().references(() => users.id),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, t => [index("contact_documents_contact_idx").on(t.organizationId, t.contactId),
  check("contact_documents_size_check", sql`${t.size} > 0 and ${t.size} <= 5242880`)]);

