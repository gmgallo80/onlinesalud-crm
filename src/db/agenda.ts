import { sql } from "drizzle-orm";
import { pgTable, uuid, text, timestamp, integer, boolean, index, uniqueIndex, check } from "drizzle-orm/pg-core";
import { contacts, leads, organizations, tasks, users } from "./schema";

/**
 * One Google Workspace account per CRM user. Tokens are sealed server-side and
 * wiped on disconnect; the row (and the "Opciones de Salud CRM" calendar id) is kept so a
 * reconnect reuses the same calendar and the CRM history stays intact.
 */
export const googleCalendarConnections = pgTable("google_calendar_connections", {
  id: uuid("id").defaultRandom().primaryKey(),
  organizationId: uuid("organization_id").notNull().references(() => organizations.id, { onDelete: "cascade" }),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  status: text("status").notNull().default("DISCONNECTED"),
  googleSub: text("google_sub"),
  googleEmail: text("google_email"),
  scopes: text("scopes").notNull().default(""),
  /** The user opted in to share free/busy with the CRM (separate scope and consent). */
  freeBusyEnabled: boolean("free_busy_enabled").notNull().default(false),
  refreshTokenSealed: text("refresh_token_sealed"),
  accessTokenSealed: text("access_token_sealed"),
  accessTokenExpiresAt: timestamp("access_token_expires_at", { withTimezone: true }),
  calendarId: text("calendar_id"),
  calendarState: text("calendar_state").notNull().default("NONE"),
  syncToken: text("sync_token"),
  syncNextAt: timestamp("sync_next_at", { withTimezone: true }),
  syncLockedUntil: timestamp("sync_locked_until", { withTimezone: true }),
  lastSyncedAt: timestamp("last_synced_at", { withTimezone: true }),
  syncFailures: integer("sync_failures").notNull().default(0),
  channelId: text("channel_id"),
  channelResourceId: text("channel_resource_id"),
  channelTokenHash: text("channel_token_hash"),
  channelExpiresAt: timestamp("channel_expires_at", { withTimezone: true }),
  lastError: text("last_error"),
  connectedAt: timestamp("connected_at", { withTimezone: true }),
  disconnectedAt: timestamp("disconnected_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, t => [
  uniqueIndex("google_calendar_connections_user_uidx").on(t.userId),
  uniqueIndex("google_calendar_connections_sub_uidx").on(t.googleSub).where(sql`${t.status} <> 'DISCONNECTED'`),
  uniqueIndex("google_calendar_connections_channel_uidx").on(t.channelId),
  index("google_calendar_connections_sync_idx").on(t.status, t.syncNextAt),
  check("google_calendar_connections_status_check", sql`${t.status} in ('ACTIVE','NEEDS_RECONNECT','DISCONNECTED')`),
  check("google_calendar_connections_calendar_check", sql`${t.calendarState} in ('NONE','OK','MISSING')`),
  check("google_calendar_connections_active_check", sql`${t.status} <> 'ACTIVE' or (${t.googleSub} is not null and ${t.refreshTokenSealed} is not null)`),
]);

/** Single-use OAuth attempts bound to the CRM user that started them. */
export const googleOauthStates = pgTable("google_oauth_states", {
  id: uuid("id").defaultRandom().primaryKey(),
  organizationId: uuid("organization_id").notNull().references(() => organizations.id, { onDelete: "cascade" }),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  stateHash: text("state_hash").notNull(),
  verifierSealed: text("verifier_sealed").notNull(),
  nonceHash: text("nonce_hash").notNull(),
  purpose: text("purpose").notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  usedAt: timestamp("used_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, t => [
  uniqueIndex("google_oauth_states_hash_uidx").on(t.stateHash),
  index("google_oauth_states_user_idx").on(t.userId, t.createdAt),
  check("google_oauth_states_purpose_check", sql`${t.purpose} in ('CONNECT','FREEBUSY')`),
]);

/**
 * Commercial agenda. The CRM is the system of record: Google only mirrors
 * confirmed appointments of connected responsibles.
 */
export const appointments = pgTable("appointments", {
  id: uuid("id").primaryKey(),
  organizationId: uuid("organization_id").notNull().references(() => organizations.id, { onDelete: "cascade" }),
  type: text("type").notNull(),
  status: text("status").notNull().default("PROPOSED"),
  title: text("title").notNull(),
  startsAt: timestamp("starts_at", { withTimezone: true }).notNull(),
  endsAt: timestamp("ends_at", { withTimezone: true }).notNull(),
  location: text("location"),
  notes: text("notes"),
  assignedToId: uuid("assigned_to_id").notNull().references(() => users.id),
  createdById: uuid("created_by_id").notNull().references(() => users.id),
  updatedById: uuid("updated_by_id").notNull().references(() => users.id),
  contactId: uuid("contact_id").references(() => contacts.id),
  leadId: uuid("lead_id").references(() => leads.id),
  taskId: uuid("task_id").references(() => tasks.id, { onDelete: "set null" }),
  outcome: text("outcome"),
  nextStep: text("next_step"),
  outcomeById: uuid("outcome_by_id").references(() => users.id),
  outcomeAt: timestamp("outcome_at", { withTimezone: true }),
  cancelledAt: timestamp("cancelled_at", { withTimezone: true }),
  cancelSource: text("cancel_source"),
  version: integer("version").notNull().default(1),
  syncStatus: text("sync_status").notNull().default("LOCAL_ONLY"),
  syncError: text("sync_error"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, t => [
  index("appointments_org_start_idx").on(t.organizationId, t.startsAt),
  index("appointments_assignee_start_idx").on(t.organizationId, t.assignedToId, t.startsAt),
  index("appointments_contact_idx").on(t.organizationId, t.contactId, t.startsAt),
  index("appointments_lead_idx").on(t.organizationId, t.leadId, t.startsAt),
  check("appointments_type_check", sql`${t.type} in ('MEETING','CALL','VIDEO_CALL')`),
  check("appointments_status_check", sql`${t.status} in ('PROPOSED','CONFIRMED','DONE','CANCELLED','NO_SHOW')`),
  check("appointments_sync_status_check", sql`${t.syncStatus} in ('LOCAL_ONLY','PENDING','SYNCED','ERROR','NEEDS_RECONNECT','UNSUPPORTED')`),
  check("appointments_duration_check", sql`${t.endsAt} > ${t.startsAt} and ${t.endsAt} - ${t.startsAt} <= interval '12 hours'`),
  check("appointments_title_check", sql`length(trim(${t.title})) between 1 and 160`),
  check("appointments_lead_contact_check", sql`${t.leadId} is null or ${t.contactId} is not null`),
  check("appointments_cancel_check", sql`(${t.status} = 'CANCELLED') = (${t.cancelledAt} is not null) and (${t.cancelSource} is null or ${t.cancelSource} in ('CRM','GOOGLE'))`),
  check("appointments_version_check", sql`${t.version} >= 1`),
]);

/**
 * Outbox and link between an appointment and its event in one connected
 * calendar. `desired` drives the worker: PRESENT creates/updates, ABSENT
 * deletes. The event id is deterministic, so retries never duplicate.
 */
export const appointmentCalendarEvents = pgTable("appointment_calendar_events", {
  id: uuid("id").defaultRandom().primaryKey(),
  organizationId: uuid("organization_id").notNull().references(() => organizations.id, { onDelete: "cascade" }),
  appointmentId: uuid("appointment_id").notNull().references(() => appointments.id, { onDelete: "cascade" }),
  connectionId: uuid("connection_id").notNull().references(() => googleCalendarConnections.id, { onDelete: "cascade" }),
  calendarId: text("calendar_id"),
  eventId: text("event_id").notNull(),
  desired: text("desired").notNull(),
  state: text("state").notNull().default("PENDING"),
  etag: text("etag"),
  /** Fingerprint of the title/time/location both sides last agreed on: tells a Google edit of those from one of other fields. */
  syncedCommitment: text("synced_commitment"),
  pushedVersion: integer("pushed_version").notNull().default(0),
  attempts: integer("attempts").notNull().default(0),
  nextAttemptAt: timestamp("next_attempt_at", { withTimezone: true }).notNull().defaultNow(),
  lockedUntil: timestamp("locked_until", { withTimezone: true }),
  lastError: text("last_error"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, t => [
  uniqueIndex("appointment_calendar_events_link_uidx").on(t.appointmentId, t.connectionId),
  uniqueIndex("appointment_calendar_events_event_uidx").on(t.connectionId, t.eventId),
  index("appointment_calendar_events_queue_idx").on(t.state, t.nextAttemptAt),
  check("appointment_calendar_events_desired_check", sql`${t.desired} in ('PRESENT','ABSENT')`),
  check("appointment_calendar_events_state_check", sql`${t.state} in ('PENDING','SYNCED','ERROR','UNSUPPORTED','REMOVED')`),
  check("appointment_calendar_events_event_id_check", sql`${t.eventId} ~ '^[a-v0-9]+$' and length(${t.eventId}) between 5 and 1024`),
]);
