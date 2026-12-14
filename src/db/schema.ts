import {
  pgTable,
  uuid,
  text,
  timestamp,
  boolean,
  integer,
  numeric,
  jsonb,
  pgEnum,
  index,
  uniqueIndex,
  date,
} from "drizzle-orm/pg-core";
import { relations, sql } from "drizzle-orm";

import {
  COMMERCIAL_CLASSIFICATIONS,
  EMAIL_STATUSES,
  INCOME_TYPES,
  LEAD_STAGES,
  LOST_REASONS,
  NO_LEAD_REASONS,
  SCORE_BANDS,
  TASK_PRIORITIES,
  TASK_SOURCES,
  TASK_STATUSES,
  TASK_TYPES,
  TIMELINES,
  TRACKING_EVENTS,
  USER_ROLES,
} from "./enums";
import type { FamilyMember } from "./family";

// ─── Enums ───────────────────────────────────────────────────────────────────

export const userRoleEnum = pgEnum("user_role", USER_ROLES);

/** Sales pipeline stage of an opportunity (lead). See `src/db/enums.ts`. */
export const leadStageEnum = pgEnum("lead_stage", LEAD_STAGES);

export const scoreBandEnum = pgEnum("score_band", SCORE_BANDS);

export const timelineEnum = pgEnum("timeline", TIMELINES);

export const incomeTypeEnum = pgEnum("income_type", INCOME_TYPES);

export const campaignPlatformEnum = pgEnum("campaign_platform", [
  "GOOGLE",
  "META",
  "MANUAL",
  "ORGANIC",
  "DIRECT",
  "OTHER",
]);

export const campaignStatusEnum = pgEnum("campaign_status", [
  "DRAFT",
  "ACTIVE",
  "PAUSED",
  "ENDED",
]);

/** Ads sync provider status (Google Ads / Meta Ads). */
export const adSyncStatusEnum = pgEnum("ad_sync_status", [
  "NOT_CONFIGURED",
  "CONNECTED",
  "SYNCING",
  "OK",
  "ERROR",
]);

export const adProviderEnum = pgEnum("ad_provider", [
  "GOOGLE_ADS",
  "META_ADS",
]);

export const currencyEnum = pgEnum("currency", ["ARS", "USD"]);

export const taskTypeEnum = pgEnum("task_type", TASK_TYPES);
export const taskStatusEnum = pgEnum("task_status", TASK_STATUSES);
export const taskPriorityEnum = pgEnum("task_priority", TASK_PRIORITIES);
/** How the task was created — MANUAL from CRM UI; AUTOMATION/AI prepared. */
export const taskSourceEnum = pgEnum("task_source", TASK_SOURCES);

export const conversationModeEnum = pgEnum("conversation_mode", [
  "AI_ACTIVE",
  "HUMAN_ACTIVE",
  "PAUSED",
]);

export const messageDirectionEnum = pgEnum("message_direction", [
  "INBOUND",
  "OUTBOUND",
]);

export const messageStatusEnum = pgEnum("message_status", [
  "PENDING",
  "SENT",
  "DELIVERED",
  "READ",
  "FAILED",
]);

export const messageSenderEnum = pgEnum("message_sender", [
  "CONTACT",
  "AGENT",
  "AI",
  "SYSTEM",
]);

export const lostReasonEnum = pgEnum("lost_reason", LOST_REASONS);

/** Commercial classification — orthogonal to pipeline stage. Default LEAD. */
export const commercialClassificationEnum = pgEnum(
  "commercial_classification",
  COMMERCIAL_CLASSIFICATIONS
);

export const noLeadReasonEnum = pgEnum("no_lead_reason", NO_LEAD_REASONS);

export const trackingEventEnum = pgEnum("tracking_event_type", TRACKING_EVENTS);

export const emailStatusEnum = pgEnum("email_status", EMAIL_STATUSES);

export const aiBusinessModeEnum = pgEnum("ai_business_mode", [
  "AI_ASSIST",
  "HUMAN",
  "AI_AUTO",
]);

// ─── Organizations ───────────────────────────────────────────────────────────

export const organizations = pgTable("organizations", {
  id: uuid("id").defaultRandom().primaryKey(),
  name: text("name").notNull(),
  slug: text("slug").notNull().unique(),
  timezone: text("timezone").notNull().default("America/Argentina/Buenos_Aires"),
  isDemo: boolean("is_demo").notNull().default(false),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

// ─── Users ───────────────────────────────────────────────────────────────────

export const users = pgTable(
  "users",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    email: text("email").notNull(),
    fullName: text("full_name").notNull(),
    /** bcrypt hash — never expose to client */
    passwordHash: text("password_hash"),
    phone: text("phone"),
    role: userRoleEnum("role").notNull().default("AGENT"),
    /** % de comisión del vendedor; null = el general de la organización. */
    commissionPct: numeric("commission_pct", { precision: 5, scale: 2 }),
    isActive: boolean("is_active").notNull().default(true),
    isDemo: boolean("is_demo").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("users_org_idx").on(t.organizationId),
    uniqueIndex("users_org_email_uidx").on(t.organizationId, t.email),
    index("users_email_idx").on(t.email),
  ]
);

// ─── Contacts ────────────────────────────────────────────────────────────────

export const contacts = pgTable(
  "contacts",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    firstName: text("first_name"),
    lastName: text("last_name"),
    phone: text("phone").notNull(),
    email: text("email"),
    whatsappId: text("whatsapp_id"),
    isProvisional: boolean("is_provisional").notNull().default(false),
    isDemo: boolean("is_demo").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("contacts_org_idx").on(t.organizationId),
    uniqueIndex("contacts_org_phone_uidx").on(t.organizationId, t.phone),
    index("contacts_whatsapp_id_idx").on(t.whatsappId),
  ]
);

// ─── Campaigns ───────────────────────────────────────────────────────────────

export const campaigns = pgTable(
  "campaigns",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    platform: campaignPlatformEnum("platform").notNull(),
    externalCampaignId: text("external_campaign_id"),
    budget: numeric("budget", { precision: 14, scale: 2 }),
    spend: numeric("spend", { precision: 14, scale: 2 }).notNull().default("0"),
    currency: currencyEnum("currency").notNull().default("ARS"),
    startDate: date("start_date"),
    endDate: date("end_date"),
    status: campaignStatusEnum("status").notNull().default("DRAFT"),
    utmCampaign: text("utm_campaign"),
    isDemo: boolean("is_demo").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("campaigns_org_idx").on(t.organizationId),
    index("campaigns_utm_idx").on(t.utmCampaign),
    index("campaigns_external_idx").on(t.externalCampaignId),
  ]
);

/**
 * Daily advertising metrics (Google/Meta/manual).
 * Commercial conversions stay in CRM leads — never trust ad platforms alone.
 */
export const campaignDailyMetrics = pgTable(
  "campaign_daily_metrics",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    campaignId: uuid("campaign_id")
      .notNull()
      .references(() => campaigns.id, { onDelete: "cascade" }),
    date: date("date").notNull(),
    spend: numeric("spend", { precision: 14, scale: 2 }).notNull().default("0"),
    impressions: integer("impressions").notNull().default(0),
    clicks: integer("clicks").notNull().default(0),
    reach: integer("reach"),
    ctr: numeric("ctr", { precision: 8, scale: 4 }),
    averageCpc: numeric("average_cpc", { precision: 14, scale: 4 }),
    conversions: numeric("conversions", { precision: 14, scale: 2 }),
    source: text("source").notNull().default("MANUAL"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("campaign_daily_metrics_campaign_idx").on(t.campaignId),
    index("campaign_daily_metrics_date_idx").on(t.date),
    index("campaign_daily_metrics_org_idx").on(t.organizationId),
    uniqueIndex("campaign_daily_metrics_uidx").on(t.campaignId, t.date, t.source),
  ]
);

/** Optional Meta Ad Set / Google Ad Group layer (prepared, UI uses Campaign first). */
export const campaignAdSets = pgTable(
  "campaign_ad_sets",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    campaignId: uuid("campaign_id")
      .notNull()
      .references(() => campaigns.id, { onDelete: "cascade" }),
    externalAdSetId: text("external_ad_set_id"),
    name: text("name").notNull(),
    status: text("status"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("campaign_ad_sets_campaign_idx").on(t.campaignId),
    index("campaign_ad_sets_external_idx").on(t.externalAdSetId),
  ]
);

export const campaignAds = pgTable(
  "campaign_ads",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    campaignId: uuid("campaign_id")
      .notNull()
      .references(() => campaigns.id, { onDelete: "cascade" }),
    adSetId: uuid("ad_set_id").references(() => campaignAdSets.id, {
      onDelete: "set null",
    }),
    externalAdId: text("external_ad_id"),
    name: text("name").notNull(),
    status: text("status"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("campaign_ads_campaign_idx").on(t.campaignId),
    index("campaign_ads_external_idx").on(t.externalAdId),
  ]
);

export const adSyncStates = pgTable(
  "ad_sync_states",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    provider: adProviderEnum("provider").notNull(),
    status: adSyncStatusEnum("status").notNull().default("NOT_CONFIGURED"),
    lastSyncAt: timestamp("last_sync_at", { withTimezone: true }),
    lastError: text("last_error"),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("ad_sync_states_org_provider_uidx").on(
      t.organizationId,
      t.provider
    ),
  ]
);

// ─── Health providers (prepagas) and plans ───────────────────────────────────

export const healthProviders = pgTable(
  "health_providers",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    slug: text("slug").notNull(),
    website: text("website"),
    notes: text("notes"),
    isActive: boolean("is_active").notNull().default(true),
    sortOrder: integer("sort_order").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("health_providers_org_slug_uidx").on(t.organizationId, t.slug),
    index("health_providers_org_idx").on(t.organizationId, t.isActive),
  ]
);

export const healthPlans = pgTable(
  "health_plans",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    providerId: uuid("provider_id")
      .notNull()
      .references(() => healthProviders.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    code: text("code"),
    notes: text("notes"),
    isActive: boolean("is_active").notNull().default(true),
    sortOrder: integer("sort_order").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("health_plans_provider_name_uidx").on(t.providerId, t.name),
    index("health_plans_org_idx").on(t.organizationId),
  ]
);

// ─── Leads ───────────────────────────────────────────────────────────────────

export const leads = pgTable(
  "leads",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    contactId: uuid("contact_id")
      .notNull()
      .references(() => contacts.id, { onDelete: "cascade" }),
    campaignId: uuid("campaign_id").references(() => campaigns.id, {
      onDelete: "set null",
    }),
    assignedToId: uuid("assigned_to_id").references(() => users.id, {
      onDelete: "set null",
    }),
    stage: leadStageEnum("stage").notNull().default("NEW"),
    score: integer("score").notNull().default(0),
    scoreBand: scoreBandEnum("score_band").notNull().default("LOW"),
    scoreBreakdown: jsonb("score_breakdown").$type<Record<string, number>>().default({}),
    timeline: timelineEnum("timeline"),
    // ── Health-plan data (prepaga) ──
    /** Titular, cónyuge, hijos… with ages. Drives the quote. */
    familyGroup: jsonb("family_group").$type<FamilyMember[]>().notNull().default([]),
    incomeType: incomeTypeEnum("income_type"),
    /** Monthly gross salary in ARS (for aportes / derivación). */
    grossSalary: numeric("gross_salary", { precision: 14, scale: 2 }),
    /** Obra social or prepaga the client has today. */
    currentCoverage: text("current_coverage"),
    zone: text("zone"),
    interestedProviderId: uuid("interested_provider_id").references(
      () => healthProviders.id,
      { onDelete: "set null" }
    ),
    quotedProviderId: uuid("quoted_provider_id").references(
      () => healthProviders.id,
      { onDelete: "set null" }
    ),
    quotedPlanId: uuid("quoted_plan_id").references(() => healthPlans.id, {
      onDelete: "set null",
    }),
    /** Monthly value quoted to the client (ARS), after aportes if any. */
    quotedAmount: numeric("quoted_amount", { precision: 14, scale: 2 }),
    quotedAt: timestamp("quoted_at", { withTimezone: true }),
    submittedAt: timestamp("submitted_at", { withTimezone: true }),
    /** Fecha de alta in the provider (WON). */
    enrollmentDate: date("enrollment_date"),
    urgencyNotes: text("urgency_notes"),
    situation: text("situation"),
    observations: text("observations"),
    lostReason: lostReasonEnum("lost_reason"),
    lostComment: text("lost_comment"),
    /**
     * Commercial classification (LEAD by default).
     * NO_LEAD excludes the row from KPIs/pipeline without deleting data.
     */
    commercialClassification: commercialClassificationEnum(
      "commercial_classification"
    )
      .notNull()
      .default("LEAD"),
    noLeadReason: noLeadReasonEnum("no_lead_reason"),
    noLeadComment: text("no_lead_comment"),
    commercialClassifiedAt: timestamp("commercial_classified_at", {
      withTimezone: true,
    }),
    commercialClassifiedById: uuid("commercial_classified_by_id").references(
      () => users.id,
      { onDelete: "set null" }
    ),
    lastContactAt: timestamp("last_contact_at", { withTimezone: true }),
    consentAt: timestamp("consent_at", { withTimezone: true }),
    consentVersion: text("consent_version"),
    source: text("source"),
    // ── Datos del titular para el alta (no van a la IA) ──
    holderDni: text("holder_dni"),
    holderCuil: text("holder_cuil"),
    holderAddress: text("holder_address"),
    holderNationality: text("holder_nationality"),
    holderMaritalStatus: text("holder_marital_status"),
    holderBirthDate: date("holder_birth_date"),
    /** F | M | X */
    holderSex: text("holder_sex"),
    /** Aportes mensuales del titular (ARS). */
    holderContributions: numeric("holder_contributions", { precision: 14, scale: 2 }),
    payerIsHolder: boolean("payer_is_holder").notNull().default(true),
    payerName: text("payer_name"),
    payerEmail: text("payer_email"),
    payerCuil: text("payer_cuil"),
    /** Nota interna para administración (no la ve el cliente). */
    adminComment: text("admin_comment"),
    // ── Seguimiento operativo ──
    responded: boolean("responded").notNull().default(false),
    interested: boolean("interested").notNull().default(false),
    /** Primera vez que el vendedor asignado abrió la ficha (sin esto se marca NUEVO). */
    firstOpenedAt: timestamp("first_opened_at", { withTimezone: true }),
    /** Primera gestión humana (cambio de etapa, nota, tarea o mensaje). */
    firstActionAt: timestamp("first_action_at", { withTimezone: true }),
    /** Archivados: oportunidad archivada (fuera del tablero y listas). */
    archivedAt: timestamp("archived_at", { withTimezone: true }),
    archivedReason: text("archived_reason"),
    /** Recontactados (0005): volvió por una campaña (Nunca respondieron, Perdidos o Archivados) y aceptó. */
    reengagedAt: timestamp("reengaged_at", { withTimezone: true }),
    reengagedCampaignId: uuid("reengaged_campaign_id"),
    isDemo: boolean("is_demo").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("leads_org_idx").on(t.organizationId),
    index("leads_archived_idx").on(t.organizationId, t.archivedAt),
    index("leads_stage_idx").on(t.stage),
    index("leads_assigned_idx").on(t.assignedToId),
    index("leads_campaign_idx").on(t.campaignId),
    index("leads_created_idx").on(t.createdAt),
    index("leads_score_idx").on(t.score),
    index("leads_commercial_classification_idx").on(
      t.organizationId,
      t.commercialClassification
    ),
    index("leads_quoted_provider_idx").on(t.organizationId, t.quotedProviderId),
    index("leads_enrollment_idx").on(t.organizationId, t.enrollmentDate),
  ]
);

// ─── Attribution ─────────────────────────────────────────────────────────────

export const attributions = pgTable(
  "attributions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    leadId: uuid("lead_id")
      .notNull()
      .references(() => leads.id, { onDelete: "cascade" }),
    // First touch (immutable after set)
    firstSource: text("first_source"),
    firstMedium: text("first_medium"),
    firstCampaign: text("first_campaign"),
    firstContent: text("first_content"),
    firstTerm: text("first_term"),
    firstLandingUrl: text("first_landing_url"),
    firstReferrer: text("first_referrer"),
    firstGclid: text("first_gclid"),
    firstFbclid: text("first_fbclid"),
    firstTouchAt: timestamp("first_touch_at", { withTimezone: true }),
    // Last touch
    lastSource: text("last_source"),
    lastMedium: text("last_medium"),
    lastCampaign: text("last_campaign"),
    lastContent: text("last_content"),
    lastTerm: text("last_term"),
    lastLandingUrl: text("last_landing_url"),
    lastReferrer: text("last_referrer"),
    lastGclid: text("last_gclid"),
    lastFbclid: text("last_fbclid"),
    lastTouchAt: timestamp("last_touch_at", { withTimezone: true }),
    convertedAt: timestamp("converted_at", { withTimezone: true }),
    visitorId: text("visitor_id"),
    sessionId: text("session_id"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("attributions_lead_uidx").on(t.leadId),
    index("attributions_visitor_idx").on(t.visitorId),
  ]
);

// ─── Tracking ────────────────────────────────────────────────────────────────

export const trackingSessions = pgTable(
  "tracking_sessions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    visitorId: text("visitor_id").notNull(),
    sessionId: text("session_id").notNull(),
    landingUrl: text("landing_url"),
    referrer: text("referrer"),
    utmSource: text("utm_source"),
    utmMedium: text("utm_medium"),
    utmCampaign: text("utm_campaign"),
    utmContent: text("utm_content"),
    utmTerm: text("utm_term"),
    gclid: text("gclid"),
    fbclid: text("fbclid"),
    deviceType: text("device_type"),
    isFirstTouch: boolean("is_first_touch").notNull().default(false),
    startedAt: timestamp("started_at", { withTimezone: true }).notNull().defaultNow(),
    lastSeenAt: timestamp("last_seen_at", { withTimezone: true }).notNull().defaultNow(),
    isDemo: boolean("is_demo").notNull().default(false),
  },
  (t) => [
    uniqueIndex("tracking_sessions_sid_uidx").on(t.sessionId),
    index("tracking_sessions_visitor_idx").on(t.visitorId),
    index("tracking_sessions_org_idx").on(t.organizationId),
    index("tracking_sessions_campaign_idx").on(t.utmCampaign),
  ]
);

export const trackingEvents = pgTable(
  "tracking_events",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    sessionId: text("session_id").notNull(),
    visitorId: text("visitor_id").notNull(),
    eventType: trackingEventEnum("event_type").notNull(),
    leadId: uuid("lead_id").references(() => leads.id, { onDelete: "set null" }),
    payload: jsonb("payload").$type<Record<string, unknown>>().default({}),
    occurredAt: timestamp("occurred_at", { withTimezone: true }).notNull().defaultNow(),
    isDemo: boolean("is_demo").notNull().default(false),
  },
  (t) => [
    index("tracking_events_org_idx").on(t.organizationId),
    index("tracking_events_type_idx").on(t.eventType),
    index("tracking_events_session_idx").on(t.sessionId),
    index("tracking_events_occurred_idx").on(t.occurredAt),
  ]
);

// ─── Conversations & Messages ────────────────────────────────────────────────

export const conversations = pgTable(
  "conversations",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    contactId: uuid("contact_id")
      .notNull()
      .references(() => contacts.id, { onDelete: "cascade" }),
    leadId: uuid("lead_id").references(() => leads.id, { onDelete: "set null" }),
    assignedToId: uuid("assigned_to_id").references(() => users.id, {
      onDelete: "set null",
    }),
    mode: conversationModeEnum("mode").notNull().default("AI_ACTIVE"),
    waConversationId: text("wa_conversation_id"),
    lastMessageAt: timestamp("last_message_at", { withTimezone: true }),
    /** Last inbound from customer — used for 24h session window */
    lastCustomerMessageAt: timestamp("last_customer_message_at", {
      withTimezone: true,
    }),
    lastMessagePreview: text("last_message_preview"),
    unreadCount: integer("unread_count").notNull().default(0),
    /** AI/system flagged conversation for human attention */
    needsHuman: boolean("needs_human").notNull().default(false),
    /** Why human attention is required */
    needsHumanReason: text("needs_human_reason"),
    /** LOW | MEDIUM | HIGH | URGENT */
    needsHumanPriority: text("needs_human_priority"),
    /** When set, auto-response is blocked until cleared (handoff / human active) */
    autoReplyBlocked: boolean("auto_reply_blocked").notNull().default(false),
    /** Deterministic slot-filling: field name awaiting short reply */
    awaitingField: text("awaiting_field"),
    isDemo: boolean("is_demo").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("conversations_org_idx").on(t.organizationId),
    index("conversations_contact_idx").on(t.contactId),
    index("conversations_last_msg_idx").on(t.lastMessageAt),
    index("conversations_needs_human_idx")
      .on(t.organizationId, t.needsHuman)
      .where(sql`${t.needsHuman} = true`),
    index("conversations_org_lead_idx")
      .on(t.organizationId, t.leadId)
      .where(sql`${t.leadId} IS NOT NULL`),
  ]
);

export const messages = pgTable(
  "messages",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    conversationId: uuid("conversation_id")
      .notNull()
      .references(() => conversations.id, { onDelete: "cascade" }),
    direction: messageDirectionEnum("direction").notNull(),
    senderType: messageSenderEnum("sender_type").notNull(),
    senderUserId: uuid("sender_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    body: text("body"),
    mediaUrl: text("media_url"),
    mediaType: text("media_type"),
    waMessageId: text("wa_message_id"),
    status: messageStatusEnum("status").notNull().default("SENT"),
    isTemplate: boolean("is_template").notNull().default(false),
    templateName: text("template_name"),
    metadata: jsonb("metadata").$type<Record<string, unknown>>().default({}),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("messages_conversation_idx").on(t.conversationId),
    index("messages_wa_id_idx").on(t.waMessageId),
    uniqueIndex("messages_wa_message_id_uidx")
      .on(t.waMessageId)
      .where(sql`${t.waMessageId} IS NOT NULL`),
  ]
);

export const conversationSummaries = pgTable("conversation_summaries", {
  id: uuid("id").defaultRandom().primaryKey(),
  conversationId: uuid("conversation_id")
    .notNull()
    .references(() => conversations.id, { onDelete: "cascade" }),
  summary: text("summary").notNull(),
  extractedData: jsonb("extracted_data").$type<Record<string, unknown>>().default({}),
  confidence: numeric("confidence", { precision: 3, scale: 2 }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

// ─── Tasks / Notes / Activities / Pipeline History ───────────────────────────

export const tasks = pgTable(
  "tasks",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    leadId: uuid("lead_id").references(() => leads.id, { onDelete: "cascade" }),
    assignedToId: uuid("assigned_to_id").references(() => users.id, {
      onDelete: "set null",
    }),
    type: taskTypeEnum("type").notNull().default("FOLLOW_UP"),
    status: taskStatusEnum("status").notNull().default("PENDING"),
    priority: taskPriorityEnum("priority").notNull().default("MEDIUM"),
    source: taskSourceEnum("source").notNull().default("MANUAL"),
    title: text("title").notNull(),
    notes: text("notes"),
    dueAt: timestamp("due_at", { withTimezone: true }),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    completedById: uuid("completed_by_id").references(() => users.id, {
      onDelete: "set null",
    }),
    isDemo: boolean("is_demo").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("tasks_org_idx").on(t.organizationId),
    index("tasks_due_idx").on(t.dueAt),
    index("tasks_assigned_idx").on(t.assignedToId),
    index("tasks_lead_idx").on(t.leadId),
    index("tasks_status_idx").on(t.status),
    index("tasks_source_idx").on(t.source),
  ]
);

export const notes = pgTable(
  "notes",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    leadId: uuid("lead_id")
      .notNull()
      .references(() => leads.id, { onDelete: "cascade" }),
    authorId: uuid("author_id").references(() => users.id, { onDelete: "set null" }),
    body: text("body").notNull(),
    isDemo: boolean("is_demo").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("notes_lead_idx").on(t.leadId)]
);

export const activities = pgTable(
  "activities",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    leadId: uuid("lead_id").references(() => leads.id, { onDelete: "set null" }),
    contactId: uuid("contact_id").references(() => contacts.id, {
      onDelete: "set null",
    }),
    actorUserId: uuid("actor_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    type: text("type").notNull(),
    description: text("description"),
    metadata: jsonb("metadata").$type<Record<string, unknown>>().default({}),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("activities_lead_idx").on(t.leadId),
    index("activities_org_idx").on(t.organizationId),
    index("activities_created_idx").on(t.createdAt),
  ]
);

export const pipelineHistory = pgTable(
  "pipeline_history",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    leadId: uuid("lead_id")
      .notNull()
      .references(() => leads.id, { onDelete: "cascade" }),
    fromStage: leadStageEnum("from_stage"),
    toStage: leadStageEnum("to_stage").notNull(),
    changedById: uuid("changed_by_id").references(() => users.id, {
      onDelete: "set null",
    }),
    comment: text("comment"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("pipeline_history_lead_idx").on(t.leadId),
    index("pipeline_history_created_idx").on(t.createdAt),
    // Funnel / time-per-stage reports.
    index("pipeline_history_org_stage_idx").on(t.organizationId, t.toStage, t.createdAt),
  ]
);

// ─── Settings ────────────────────────────────────────────────────────────────

export const settings = pgTable(
  "settings",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    key: text("key").notNull(),
    value: jsonb("value").$type<Record<string, unknown>>().notNull().default({}),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("settings_org_key_uidx").on(t.organizationId, t.key)]
);

// ─── Assistant / Knowledge / Jobs (FASE 1) ───────────────────────────────────

export const knowledgeDocStatusEnum = pgEnum("knowledge_doc_status", [
  "DRAFT",
  "ACTIVE",
  "ARCHIVED",
]);

export const assistantRunStatusEnum = pgEnum("assistant_run_status", [
  "PENDING",
  "RUNNING",
  "SUCCEEDED",
  "FAILED",
  "SKIPPED",
]);

export const assistantSuggestionStatusEnum = pgEnum("assistant_suggestion_status", [
  "PENDING",
  "USED",
  "EDITED",
  "DISCARDED",
]);

export const backgroundJobStatusEnum = pgEnum("background_job_status", [
  "PENDING",
  "RUNNING",
  "SUCCEEDED",
  "FAILED",
  "DEAD",
]);

export const knowledgeCategories = pgTable(
  "knowledge_categories",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    slug: text("slug").notNull(),
    description: text("description"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("knowledge_categories_org_slug_uidx").on(t.organizationId, t.slug),
    index("knowledge_categories_org_idx").on(t.organizationId),
  ]
);

export const knowledgeDocuments = pgTable(
  "knowledge_documents",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    categoryId: uuid("category_id").references(() => knowledgeCategories.id, {
      onDelete: "set null",
    }),
    title: text("title").notNull(),
    body: text("body").notNull().default(""),
    status: knowledgeDocStatusEnum("status").notNull().default("DRAFT"),
    version: integer("version").notNull().default(1),
    createdById: uuid("created_by_id").references(() => users.id, {
      onDelete: "set null",
    }),
    updatedById: uuid("updated_by_id").references(() => users.id, {
      onDelete: "set null",
    }),
    publishedAt: timestamp("published_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("knowledge_documents_org_status_idx").on(t.organizationId, t.status),
    index("knowledge_documents_category_idx").on(t.categoryId),
  ]
);

export const knowledgeDocumentVersions = pgTable(
  "knowledge_document_versions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    documentId: uuid("document_id")
      .notNull()
      .references(() => knowledgeDocuments.id, { onDelete: "cascade" }),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    version: integer("version").notNull(),
    title: text("title").notNull(),
    body: text("body").notNull(),
    status: knowledgeDocStatusEnum("status").notNull(),
    createdById: uuid("created_by_id").references(() => users.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("knowledge_doc_versions_uidx").on(t.documentId, t.version),
    index("knowledge_doc_versions_org_idx").on(t.organizationId),
  ]
);

export const assistantRuns = pgTable(
  "assistant_runs",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    conversationId: uuid("conversation_id").references(() => conversations.id, {
      onDelete: "set null",
    }),
    messageId: uuid("message_id").references(() => messages.id, {
      onDelete: "set null",
    }),
    provider: text("provider"),
    model: text("model"),
    scope: text("scope"),
    intent: text("intent"),
    confidence: numeric("confidence", { precision: 4, scale: 3 }),
    policyAction: text("policy_action"),
    assistantSkipped: boolean("assistant_skipped").notNull().default(false),
    skipReason: text("skip_reason"),
    inputTokens: integer("input_tokens"),
    cachedInputTokens: integer("cached_input_tokens"),
    outputTokens: integer("output_tokens"),
    estimatedCostUsd: numeric("estimated_cost_usd", { precision: 12, scale: 6 }),
    latencyMs: integer("latency_ms"),
    status: assistantRunStatusEnum("status").notNull().default("PENDING"),
    error: text("error"),
    metadata: jsonb("metadata").$type<Record<string, unknown>>().default({}),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("assistant_runs_org_created_idx").on(t.organizationId, t.createdAt),
    index("assistant_runs_conversation_idx").on(t.conversationId),
    index("assistant_runs_model_idx").on(t.organizationId, t.model),
  ]
);

export const assistantSuggestions = pgTable(
  "assistant_suggestions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    conversationId: uuid("conversation_id")
      .notNull()
      .references(() => conversations.id, { onDelete: "cascade" }),
    runId: uuid("run_id").references(() => assistantRuns.id, {
      onDelete: "set null",
    }),
    suggestedBody: text("suggested_body").notNull(),
    finalBody: text("final_body"),
    status: assistantSuggestionStatusEnum("status").notNull().default("PENDING"),
    decidedById: uuid("decided_by_id").references(() => users.id, {
      onDelete: "set null",
    }),
    decidedAt: timestamp("decided_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("assistant_suggestions_conv_idx").on(t.conversationId, t.status),
    index("assistant_suggestions_org_idx").on(t.organizationId, t.status),
  ]
);

export const aiModelPricing = pgTable(
  "ai_model_pricing",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    provider: text("provider").notNull(),
    model: text("model").notNull(),
    inputUsdPer1M: numeric("input_usd_per_1m", { precision: 12, scale: 6 }).notNull(),
    cachedInputUsdPer1M: numeric("cached_input_usd_per_1m", {
      precision: 12,
      scale: 6,
    }),
    outputUsdPer1M: numeric("output_usd_per_1m", { precision: 12, scale: 6 }).notNull(),
    effectiveFrom: timestamp("effective_from", { withTimezone: true })
      .notNull()
      .defaultNow(),
    effectiveTo: timestamp("effective_to", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("ai_model_pricing_lookup_idx").on(t.provider, t.model, t.effectiveFrom),
  ]
);

export const backgroundJobs = pgTable(
  "background_jobs",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id").references(() => organizations.id, {
      onDelete: "cascade",
    }),
    type: text("type").notNull(),
    payload: jsonb("payload").$type<Record<string, unknown>>().notNull().default({}),
    status: backgroundJobStatusEnum("status").notNull().default("PENDING"),
    attempts: integer("attempts").notNull().default(0),
    maxAttempts: integer("max_attempts").notNull().default(5),
    runAfter: timestamp("run_after", { withTimezone: true }).notNull().defaultNow(),
    lockedAt: timestamp("locked_at", { withTimezone: true }),
    lockedBy: text("locked_by"),
    lastError: text("last_error"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("background_jobs_poll_idx").on(t.status, t.runAfter),
    index("background_jobs_org_idx").on(t.organizationId),
  ]
);

// ─── Relations ───────────────────────────────────────────────────────────────

export const organizationsRelations = relations(organizations, ({ many }) => ({
  users: many(users),
  contacts: many(contacts),
  leads: many(leads),
  campaigns: many(campaigns),
}));

export const usersRelations = relations(users, ({ one, many }) => ({
  organization: one(organizations, {
    fields: [users.organizationId],
    references: [organizations.id],
  }),
  assignedLeads: many(leads),
  tasks: many(tasks),
}));

export const contactsRelations = relations(contacts, ({ one, many }) => ({
  organization: one(organizations, {
    fields: [contacts.organizationId],
    references: [organizations.id],
  }),
  leads: many(leads),
  conversations: many(conversations),
}));

export const leadsRelations = relations(leads, ({ one, many }) => ({
  organization: one(organizations, {
    fields: [leads.organizationId],
    references: [organizations.id],
  }),
  contact: one(contacts, {
    fields: [leads.contactId],
    references: [contacts.id],
  }),
  interestedProvider: one(healthProviders, {
    fields: [leads.interestedProviderId],
    references: [healthProviders.id],
  }),
  quotedPlan: one(healthPlans, {
    fields: [leads.quotedPlanId],
    references: [healthPlans.id],
  }),
  campaign: one(campaigns, {
    fields: [leads.campaignId],
    references: [campaigns.id],
  }),
  assignedTo: one(users, {
    fields: [leads.assignedToId],
    references: [users.id],
  }),
  attribution: one(attributions),
  tasks: many(tasks),
  notes: many(notes),
  activities: many(activities),
  pipelineHistory: many(pipelineHistory),
}));

export const campaignsRelations = relations(campaigns, ({ one, many }) => ({
  organization: one(organizations, {
    fields: [campaigns.organizationId],
    references: [organizations.id],
  }),
  leads: many(leads),
  dailyMetrics: many(campaignDailyMetrics),
  adSets: many(campaignAdSets),
  ads: many(campaignAds),
}));

export const campaignDailyMetricsRelations = relations(
  campaignDailyMetrics,
  ({ one }) => ({
    campaign: one(campaigns, {
      fields: [campaignDailyMetrics.campaignId],
      references: [campaigns.id],
    }),
  })
);

export const campaignAdSetsRelations = relations(campaignAdSets, ({ one, many }) => ({
  campaign: one(campaigns, {
    fields: [campaignAdSets.campaignId],
    references: [campaigns.id],
  }),
  ads: many(campaignAds),
}));

export const campaignAdsRelations = relations(campaignAds, ({ one }) => ({
  campaign: one(campaigns, {
    fields: [campaignAds.campaignId],
    references: [campaigns.id],
  }),
  adSet: one(campaignAdSets, {
    fields: [campaignAds.adSetId],
    references: [campaignAdSets.id],
  }),
}));

export const conversationsRelations = relations(conversations, ({ one, many }) => ({
  contact: one(contacts, {
    fields: [conversations.contactId],
    references: [contacts.id],
  }),
  lead: one(leads, {
    fields: [conversations.leadId],
    references: [leads.id],
  }),
  messages: many(messages),
}));

export const messagesRelations = relations(messages, ({ one }) => ({
  conversation: one(conversations, {
    fields: [messages.conversationId],
    references: [conversations.id],
  }),
}));


// ─── Health notes (preexistencias) ───────────────────────────────────────────

/**
 * Client health data (preexistencias). Separate table so list queries and the
 * AI context never load it by accident. Read/write gated by the
 * `view_health_data` capability; every change is audited in `activities`
 * without the content.
 */
export const leadHealthNotes = pgTable(
  "lead_health_notes",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    leadId: uuid("lead_id")
      .notNull()
      .references(() => leads.id, { onDelete: "cascade" }),
    /** Free text, as declared by the client. */
    body: text("body").notNull(),
    /** Only flag the AI qualification may see: "declares preexistences: yes/no". */
    hasPreexisting: boolean("has_preexisting"),
    weightKg: numeric("weight_kg", { precision: 5, scale: 1 }),
    heightCm: integer("height_cm"),
    lastMenstruationDate: date("last_menstruation_date"),
    updatedById: uuid("updated_by_id").references(() => users.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("lead_health_notes_lead_uidx").on(t.leadId)]
);

// ─── Email ───────────────────────────────────────────────────────────────────

/** Editable email templates. Body supports {{variables}} (see email-templates). */
export const emailTemplates = pgTable(
  "email_templates",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    key: text("key").notNull(),
    name: text("name").notNull(),
    subject: text("subject").notNull(),
    body: text("body").notNull(),
    isActive: boolean("is_active").notNull().default(true),
    updatedById: uuid("updated_by_id").references(() => users.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("email_templates_org_key_uidx").on(t.organizationId, t.key)]
);

/** Every email sent from the CRM (or simulated in mock mode). */
export const emailMessages = pgTable(
  "email_messages",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    leadId: uuid("lead_id").references(() => leads.id, { onDelete: "set null" }),
    contactId: uuid("contact_id").references(() => contacts.id, {
      onDelete: "set null",
    }),
    templateId: uuid("template_id").references(() => emailTemplates.id, {
      onDelete: "set null",
    }),
    toAddress: text("to_address").notNull(),
    subject: text("subject").notNull(),
    body: text("body").notNull(),
    status: emailStatusEnum("status").notNull(),
    providerMessageId: text("provider_message_id"),
    error: text("error"),
    sentById: uuid("sent_by_id").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("email_messages_lead_idx").on(t.leadId, t.createdAt),
    index("email_messages_org_idx").on(t.organizationId, t.createdAt),
  ]
);

export const healthProvidersRelations = relations(healthProviders, ({ many }) => ({
  plans: many(healthPlans),
}));

export const healthPlansRelations = relations(healthPlans, ({ one }) => ({
  provider: one(healthProviders, {
    fields: [healthPlans.providerId],
    references: [healthProviders.id],
  }),
}));
