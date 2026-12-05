import { boolean, index, integer, pgTable, primaryKey, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";

import { contacts, organizations, users } from "./schema";

// Contact labels, organized in groups (e.g. "Interés" → Derivación de aportes, Monotributo).
// An exclusive group allows at most one of its tags per contact (e.g. "Temperatura": frío / tibio / caliente).
export const contactTagGroups = pgTable(
  "contact_tag_groups",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id").notNull().references(() => organizations.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    color: text("color").notNull().default("slate"),
    isExclusive: boolean("is_exclusive").notNull().default(false),
    sortOrder: integer("sort_order").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("contact_tag_groups_org_name_uidx").on(t.organizationId, t.name)]
);

export const contactTags = pgTable(
  "contact_tags",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id").notNull().references(() => organizations.id, { onDelete: "cascade" }),
    groupId: uuid("group_id").notNull().references(() => contactTagGroups.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    /** null = use the group's color. */
    color: text("color"),
    isActive: boolean("is_active").notNull().default(true),
    sortOrder: integer("sort_order").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("contact_tags_group_name_uidx").on(t.groupId, t.name),
    index("contact_tags_org_idx").on(t.organizationId),
  ]
);

export const contactTagAssignments = pgTable(
  "contact_tag_assignments",
  {
    contactId: uuid("contact_id").notNull().references(() => contacts.id, { onDelete: "cascade" }),
    tagId: uuid("tag_id").notNull().references(() => contactTags.id, { onDelete: "cascade" }),
    organizationId: uuid("organization_id").notNull().references(() => organizations.id, { onDelete: "cascade" }),
    createdById: uuid("created_by_id").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.contactId, t.tagId] }),
    index("contact_tag_assignments_tag_idx").on(t.organizationId, t.tagId),
  ]
);
