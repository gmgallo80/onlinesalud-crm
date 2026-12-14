import { boolean, index, integer, jsonb, pgTable, primaryKey, text, timestamp, uuid } from "drizzle-orm/pg-core";

import { contacts, leads, organizations, users } from "./schema";

/**
 * "Cuando pasa X → hacer Y". Triggers: TAG_ADDED, STAGE_ENTERED, LEAD_CREATED, IDLE_IN_STAGE.
 * Actions: CREATE_TASK, ADD_TAG, REMOVE_TAG, SEND_EMAIL, SEND_WHATSAPP. Config shapes live in
 * features/automation/types.ts.
 */
export const automationRules = pgTable(
  "automation_rules",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id").notNull().references(() => organizations.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    isActive: boolean("is_active").notNull().default(true),
    triggerType: text("trigger_type").notNull(),
    triggerConfig: jsonb("trigger_config").$type<Record<string, unknown>>().notNull().default({}),
    actionType: text("action_type").notNull(),
    actionConfig: jsonb("action_config").$type<Record<string, unknown>>().notNull().default({}),
    runCount: integer("run_count").notNull().default(0),
    lastRunAt: timestamp("last_run_at", { withTimezone: true }),
    createdById: uuid("created_by_id").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("automation_rules_org_trigger_idx").on(t.organizationId, t.triggerType, t.isActive)]
);

export const automationExecutions = pgTable(
  "automation_executions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id").notNull().references(() => organizations.id, { onDelete: "cascade" }),
    ruleId: uuid("rule_id").notNull().references(() => automationRules.id, { onDelete: "cascade" }),
    leadId: uuid("lead_id").references(() => leads.id, { onDelete: "set null" }),
    contactId: uuid("contact_id").references(() => contacts.id, { onDelete: "set null" }),
    /** OK | FAILED | SKIPPED */
    status: text("status").notNull(),
    detail: text("detail"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("automation_executions_rule_lead_idx").on(t.ruleId, t.leadId),
    index("automation_executions_org_created_idx").on(t.organizationId, t.createdAt),
  ]
);

/** Envío masivo a contactos elegidos por etiquetas (no confundir con campañas de Meta Ads). */
export const outreachCampaigns = pgTable(
  "outreach_campaigns",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id").notNull().references(() => organizations.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    /** EMAIL | WHATSAPP | TASK */
    channel: text("channel").notNull(),
    audience: jsonb("audience").$type<Record<string, unknown>>().notNull().default({}),
    config: jsonb("config").$type<Record<string, unknown>>().notNull().default({}),
    /** SENT | PARTIAL | FAILED */
    status: text("status").notNull().default("SENT"),
    recipients: integer("recipients").notNull().default(0),
    sent: integer("sent").notNull().default(0),
    failed: integer("failed").notNull().default(0),
    skipped: integer("skipped").notNull().default(0),
    createdById: uuid("created_by_id").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("outreach_campaigns_org_idx").on(t.organizationId, t.createdAt)]
);

export const outreachRecipients = pgTable(
  "outreach_recipients",
  {
    campaignId: uuid("campaign_id").notNull().references(() => outreachCampaigns.id, { onDelete: "cascade" }),
    contactId: uuid("contact_id").notNull().references(() => contacts.id, { onDelete: "cascade" }),
    leadId: uuid("lead_id").references(() => leads.id, { onDelete: "set null" }),
    /** SENT | MOCK | FAILED | SKIPPED */
    status: text("status").notNull(),
    detail: text("detail"),
    /** Result of the campaign for this person (0005): ACCEPTED (back to the funnel as Recontactado) | DECLINED. */
    response: text("response"),
    respondedAt: timestamp("responded_at", { withTimezone: true }),
    responseById: uuid("response_by_id").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.campaignId, t.contactId] })]
);
