/**
 * Integration (local Postgres + simulated Google): commercial agenda,
 * permissions, Google Workspace connection and two-way sync. No network.
 */
import { and, eq, inArray, sql } from "drizzle-orm";
import { nanoid } from "nanoid";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { db, isDbConfigured } from "@/db";
import { appointmentCalendarEvents, appointments, googleCalendarConnections, googleOauthStates } from "@/db/agenda";
import { activities, contacts, leads, messages, organizations, tasks, users } from "@/db/schema";
import { zonedToUtc } from "@/features/agenda/domain";
import { FakeGoogle, TEST_CONFIG, type FakeIdentity } from "@/integrations/google-calendar/__tests__/fake-google";
import { readGoogleCalendarConfig, SCOPE_FREEBUSY } from "@/integrations/google-calendar/config";
import { seal } from "@/integrations/google-calendar/crypto";
import { GoogleApiError } from "@/integrations/google-calendar/types";
import type { UserRole } from "@/lib/auth/types";
import {
  AgendaAccessError,
  AgendaConflictError,
  AgendaValidationError,
  changeAppointmentStatus,
  createAppointment,
  recordAppointmentOutcome,
  retryAppointmentSync,
  updateAppointment,
  type AgendaActor,
} from "@/services/agenda";
import { appointmentFormOptions, checkAvailability, getAppointmentDetail, listAppointments, listLinkedAppointments } from "@/services/agenda-queries";
import { CREDENTIALS_UNREADABLE_MESSAGE } from "@/services/calendar-plan";
import { handleCalendarNotification } from "@/services/calendar-pull";
import {
  acceptNewTokenKey,
  inspectTokenKey,
  pushAppointmentNow,
  runCalendarSyncOnce,
  TokenKeyConfirmationError,
  TokenKeyMismatchError,
} from "@/services/calendar-worker";
import { ContactAccessError, getContact } from "@/services/contact-workspace";
import type { GoogleDeps } from "@/services/google-access";
import {
  completeGoogleAuth,
  connectionView,
  disconnectGoogle,
  recreateCrmCalendar,
  startGoogleAuth,
  type AuthPurpose,
} from "@/services/google-calendar-connection";

const run = isDbConfigured();
const DOMAIN = "onlinesalud.com.ar";

describe.runIf(run)("commercial agenda + Google Calendar (simulated)", () => {
  const suffix = nanoid(8).replace(/[^a-zA-Z0-9]/g, "x").toLowerCase();
  let ready = false;
  let orgId = "";
  let otherOrgId = "";
  const u = { admin: "", manager: "", agentA: "", agentB: "", outsider: "" };
  const roles: Record<keyof typeof u, UserRole> = { admin: "ADMIN", manager: "CONTACT_MANAGER", agentA: "AGENT", agentB: "AGENT", outsider: "ADMIN" };
  const emails: Record<keyof typeof u, string> = { admin: "", manager: "", agentA: "", agentB: "", outsider: "" };
  let contactId = "";
  let soloContactId = "";
  let leadA = "";
  let leadB = "";
  let soloLead = "";
  let fake: FakeGoogle;
  let deps: GoogleDeps;
  let clock = 0;

  const actor = (who: keyof typeof u): AgendaActor => ({ id: u[who], organizationId: who === "outsider" ? otherOrgId : orgId, role: roles[who] });
  const now = () => new Date(Date.now() + clock);

  // A Buenos Aires date some days ahead, so the appointment is in the future.
  const day = (offset: number) => {
    const d = new Date(Date.now() + offset * 86_400_000);
    return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Argentina/Buenos_Aires" }).format(d);
  };
  const form = (overrides: Record<string, unknown> = {}) => ({
    requestId: crypto.randomUUID(),
    type: "CALL",
    title: `Llamada cotización ${suffix}`,
    date: day(5),
    startTime: "10:00",
    endTime: "11:00",
    location: "Oficina Opciones de Salud",
    notes: "NOTA-INTERNA-SECRETA comisión 3%",
    contactId,
    leadId: leadA,
    ...overrides,
  });
  const edit = (id: string, version: number, overrides: Record<string, unknown> = {}) => ({ ...form(), version, ...overrides, requestId: undefined, id });

  async function create(who: keyof typeof u, overrides: Record<string, unknown> = {}) {
    const r = await createAppointment(actor(who), form(overrides), now());
    return r.id;
  }
  const row = async (id: string) => (await db.select().from(appointments).where(eq(appointments.id, id)))[0];
  const links = (id: string) => db.select().from(appointmentCalendarEvents).where(eq(appointmentCalendarEvents.appointmentId, id));
  const conn = async (who: keyof typeof u) => (await db.select().from(googleCalendarConnections).where(eq(googleCalendarConnections.userId, u[who])))[0];

  async function confirm(who: keyof typeof u, id: string) {
    const r = await row(id);
    await changeAppointmentStatus(actor(who), id, { status: "CONFIRMED", version: r.version }, now());
  }

  async function oauth(who: keyof typeof u, identity: FakeIdentity, purpose: AuthPurpose = "CONNECT") {
    const url = new URL(await startGoogleAuth(db, actor(who), purpose, deps));
    fake.nextNonce = url.searchParams.get("nonce")!;
    fake.nextIdentity = identity;
    return completeGoogleAuth(db, actor(who), { state: url.searchParams.get("state"), code: "good-code", error: null }, deps);
  }
  const connect = (who: keyof typeof u, sub = `sub-${who}-${suffix}`) => oauth(who, { sub, email: emails[who] });

  beforeAll(async () => {
    try {
      await db.execute(sql`select 1 from appointments limit 0`);
      ready = true;
    } catch {
      return;
    }
    const [org] = await db.insert(organizations).values({ name: `Agenda ${suffix}`, slug: `agenda-${suffix}` }).returning({ id: organizations.id });
    orgId = org.id;
    const [other] = await db.insert(organizations).values({ name: `Agenda other ${suffix}`, slug: `agenda-o-${suffix}` }).returning({ id: organizations.id });
    otherOrgId = other.id;
    for (const tag of Object.keys(u) as (keyof typeof u)[]) {
      emails[tag] = `${tag.toLowerCase()}-${suffix}@${DOMAIN}`;
      const [r] = await db
        .insert(users)
        .values({ organizationId: tag === "outsider" ? otherOrgId : orgId, email: emails[tag], fullName: `Agenda ${tag}`, role: roles[tag], passwordHash: "x" })
        .returning({ id: users.id });
      u[tag] = r.id;
    }
    const n = String(Date.now()).slice(-6);
    [{ id: contactId }] = await db.insert(contacts).values({ organizationId: orgId, phone: `54911${n}31`, firstName: "Ana", lastName: "Cliente" }).returning({ id: contacts.id });
    [{ id: soloContactId }] = await db.insert(contacts).values({ organizationId: orgId, phone: `54911${n}32`, firstName: "Solo", lastName: "DeA" }).returning({ id: contacts.id });
    const mkLead = async (contact: string, assignedToId: string) =>
      (await db.insert(leads).values({ organizationId: orgId, contactId: contact, assignedToId, stage: "NEW", source: "MANUAL" }).returning({ id: leads.id }))[0].id;
    leadA = await mkLead(contactId, u.agentA);
    leadB = await mkLead(contactId, u.agentB);
    soloLead = await mkLead(soloContactId, u.agentA);
  });

  beforeEach(async () => {
    if (ready) {
      // Each test starts with nobody connected (and a fresh simulated Google).
      await db.delete(googleOauthStates).where(eq(googleOauthStates.organizationId, orgId));
      await db.delete(googleCalendarConnections).where(eq(googleCalendarConnections.organizationId, orgId));
      await db.delete(appointments).where(eq(appointments.organizationId, orgId));
    }
    fake = new FakeGoogle();
    deps = { api: fake, config: TEST_CONFIG, now };
    clock = 0;
  });

  afterAll(async () => {
    if (!ready) return;
    const orgs = [orgId, otherOrgId];
    await db.delete(activities).where(inArray(activities.organizationId, orgs));
    await db.delete(appointments).where(inArray(appointments.organizationId, orgs));
    await db.delete(googleOauthStates).where(inArray(googleOauthStates.organizationId, orgs));
    await db.delete(googleCalendarConnections).where(inArray(googleCalendarConnections.organizationId, orgs));
    await db.delete(tasks).where(inArray(tasks.organizationId, orgs));
    await db.delete(leads).where(inArray(leads.organizationId, orgs));
    await db.delete(contacts).where(inArray(contacts.organizationId, orgs));
    await db.delete(users).where(inArray(users.organizationId, orgs));
    await db.delete(organizations).where(inArray(organizations.id, orgs));
  });

  // ── Domain ────────────────────────────────────────────────────────────────

  describe("dates and validation", () => {
    it("stores Buenos Aires wall time as UTC and rejects invalid ranges", async () => {
      if (!ready) return;
      expect(zonedToUtc("2026-10-20", "10:00")?.toISOString()).toBe("2026-10-20T13:00:00.000Z");
      expect(zonedToUtc("2026-02-30", "10:00")).toBeNull();
      const id = await create("agentA", { date: "2026-12-31", startTime: "22:30", endTime: "23:30" });
      expect((await row(id)).startsAt.toISOString()).toBe("2027-01-01T01:30:00.000Z");
      await expect(createAppointment(actor("agentA"), form({ startTime: "11:00", endTime: "10:00" }))).rejects.toBeInstanceOf(AgendaValidationError);
      await expect(createAppointment(actor("agentA"), form({ startTime: "10:00", endTime: "10:00" }))).rejects.toBeInstanceOf(AgendaValidationError);
      await expect(createAppointment(actor("agentA"), form({ startTime: "06:00", endTime: "19:00" }))).rejects.toThrow("12 horas");
      await expect(createAppointment(actor("agentA"), form({ date: "2026-13-01" }))).rejects.toBeInstanceOf(AgendaValidationError);
    });

    it("enforces coherent relations", async () => {
      if (!ready) return;
      await expect(createAppointment(actor("manager"), form({ contactId: soloContactId, leadId: leadA }))).rejects.toThrow("no pertenece al contacto");
      // An opportunity without contact takes the opportunity's contact.
      const id = await create("manager", { contactId: "", leadId: leadA });
      expect((await row(id)).contactId).toBe(contactId);
      // Internal meeting without contact or opportunity.
      const meeting = await create("manager", { type: "MEETING", contactId: "", leadId: "", title: "Reunión de equipo" });
      expect((await row(meeting)).contactId).toBeNull();
      // Database guards survive a buggy caller.
      await expect(db.update(appointments).set({ contactId: null }).where(eq(appointments.id, id))).rejects.toThrow();
      await expect(db.update(appointments).set({ endsAt: (await row(id)).startsAt }).where(eq(appointments.id, id))).rejects.toThrow();
    });
  });

  // ── Permissions ───────────────────────────────────────────────────────────

  describe("permissions and IDOR", () => {
    it("lets agents manage only their own appointments and links they already see", async () => {
      if (!ready) return;
      const id = await create("agentA");
      await expect(createAppointment(actor("agentA"), form({ leadId: leadB }))).rejects.toBeInstanceOf(AgendaAccessError);
      await expect(createAppointment(actor("agentA"), form({ assignedToId: u.agentB }))).rejects.toThrow("otra persona");
      await expect(getAppointmentDetail(actor("agentB"), id)).rejects.toBeInstanceOf(AgendaAccessError);
      await expect(updateAppointment(actor("agentB"), id, edit(id, 1))).rejects.toBeInstanceOf(AgendaAccessError);
      await expect(changeAppointmentStatus(actor("agentB"), id, { status: "CANCELLED", version: 1 })).rejects.toBeInstanceOf(AgendaAccessError);
      await expect(retryAppointmentSync(actor("agentB"), id)).rejects.toBeInstanceOf(AgendaAccessError);
      const seen = await listAppointments(actor("agentB"), { from: new Date(0), to: new Date(Date.now() + 400 * 86_400_000) });
      expect(seen.map((a) => a.id)).not.toContain(id);
      // An agent cannot hand an appointment to someone else by sending their id.
      await expect(updateAppointment(actor("agentA"), id, edit(id, 1, { assignedToId: u.agentB }))).rejects.toThrow("otra persona");
    });

    it("lets coordination manage everything and reassign", async () => {
      if (!ready) return;
      const id = await create("agentA");
      expect((await getAppointmentDetail(actor("manager"), id)).id).toBe(id);
      await updateAppointment(actor("manager"), id, edit(id, 1, { assignedToId: u.agentB, leadId: leadB }));
      const a = await row(id);
      expect(a.assignedToId).toBe(u.agentB);
      expect((await getAppointmentDetail(actor("agentB"), id)).id).toBe(id);
      await expect(getAppointmentDetail(actor("agentA"), id)).rejects.toBeInstanceOf(AgendaAccessError);
    });

    it("never widens contact or opportunity access by taking part in an appointment", async () => {
      if (!ready) return;
      const id = await create("manager", { contactId: soloContactId, leadId: soloLead, assignedToId: u.agentB });
      const detail = await getAppointmentDetail(actor("agentB"), id);
      expect(detail.contact).toBe("hidden");
      expect(detail.lead).toBe("hidden");
      await expect(getContact(actor("agentB"), soloContactId)).rejects.toBeInstanceOf(ContactAccessError);
      // Keeping a link the agent cannot see is allowed; reading or replacing it is not.
      await updateAppointment(actor("agentB"), id, edit(id, 1, { contactId: "__keep__", leadId: "__keep__", title: "Llamada reprogramada" }));
      expect((await row(id)).contactId).toBe(soloContactId);
      await expect(updateAppointment(actor("agentB"), id, edit(id, 2, { contactId, leadId: leadA }))).rejects.toBeInstanceOf(AgendaAccessError);
    });

    it("isolates organizations and rejects malformed ids", async () => {
      if (!ready) return;
      const id = await create("agentA");
      await expect(getAppointmentDetail(actor("outsider"), id)).rejects.toBeInstanceOf(AgendaAccessError);
      await expect(updateAppointment(actor("outsider"), id, edit(id, 1))).rejects.toBeInstanceOf(AgendaAccessError);
      await expect(createAppointment(actor("outsider"), form())).rejects.toBeInstanceOf(AgendaAccessError);
      await expect(getAppointmentDetail(actor("admin"), "nope")).rejects.toBeInstanceOf(AgendaAccessError);
      // Reusing another user's requestId never returns their appointment.
      await expect(createAppointment(actor("agentB"), { ...form({ leadId: leadB }), requestId: id })).rejects.toBeInstanceOf(AgendaAccessError);
    });

    it("rejects stale edits (concurrent changes) and invalid transitions", async () => {
      if (!ready) return;
      const id = await create("agentA");
      await updateAppointment(actor("agentA"), id, edit(id, 1, { title: "Primera edición" }));
      await expect(updateAppointment(actor("manager"), id, edit(id, 1, { title: "Edición vieja" }))).rejects.toBeInstanceOf(AgendaConflictError);
      await expect(changeAppointmentStatus(actor("agentA"), id, { status: "DONE", version: 2 })).rejects.toBeInstanceOf(AgendaValidationError);
      await confirm("agentA", id);
      // Future appointment: cannot be marked as done or no-show yet.
      await expect(changeAppointmentStatus(actor("agentA"), id, { status: "DONE", version: 3 }, now())).rejects.toThrow("ya comenzó");
      await changeAppointmentStatus(actor("agentA"), id, { status: "DONE", version: 3 }, new Date(Date.now() + 30 * 86_400_000));
      await expect(updateAppointment(actor("agentA"), id, edit(id, 4))).rejects.toThrow("no se modifica");
      await recordAppointmentOutcome(actor("agentA"), id, { version: 4, outcome: "Le gustó, pide segunda visita", nextStep: "Coordinar con propietario" });
      const a = await row(id);
      expect([a.status, a.outcome, a.outcomeById]).toEqual(["DONE", "Le gustó, pide segunda visita", u.agentA]);
    });
  });

  // ── OAuth ─────────────────────────────────────────────────────────────────

  describe("Google Workspace connection", () => {
    it("binds state to the user, verifies domain and identity server-side", async () => {
      if (!ready) return;
      // State from another user, reused state and missing state are rejected.
      const url = new URL(await startGoogleAuth(db, actor("agentA"), "CONNECT", deps));
      expect(url.searchParams.get("code_challenge_method")).toBe("S256");
      expect(url.searchParams.get("access_type")).toBe("offline");
      expect(url.searchParams.get("scope")).toBe("openid email https://www.googleapis.com/auth/calendar.app.created");
      const state = url.searchParams.get("state")!;
      fake.nextNonce = url.searchParams.get("nonce")!;
      fake.nextIdentity = { sub: `sub-agentA-${suffix}`, email: emails.agentA };
      expect(await completeGoogleAuth(db, actor("agentB"), { state, code: "good-code", error: null }, deps)).toBe("INVALID_STATE");
      expect(await completeGoogleAuth(db, actor("agentA"), { state: "forged", code: "good-code", error: null }, deps)).toBe("INVALID_STATE");
      expect(await completeGoogleAuth(db, actor("agentA"), { state, code: "good-code", error: null }, deps)).toBe("CONNECTED");
      expect(await completeGoogleAuth(db, actor("agentA"), { state, code: "good-code", error: null }, deps)).toBe("INVALID_STATE");
      const c = await conn("agentA");
      expect([c.status, c.googleEmail, c.calendarState]).toEqual(["ACTIVE", emails.agentA, "OK"]);
      // Tokens are sealed: neither value appears in the row.
      expect(JSON.stringify(c)).not.toMatch(/refresh-\d|access-\d/);
      await disconnectGoogle(db, actor("agentA"), deps);
    });

    it("rejects other domains, other people's accounts and missing scopes", async () => {
      if (!ready) return;
      expect(await oauth("agentB", { sub: `sub-x-${suffix}`, email: `agentb-${suffix}@gmail.com`, hd: "" })).toBe("WRONG_DOMAIN");
      expect(await oauth("agentB", { sub: `sub-x-${suffix}`, email: `agentb-${suffix}@otra.com.ar` })).toBe("WRONG_DOMAIN");
      expect(await oauth("agentB", { sub: `sub-x-${suffix}`, email: `agentb-${suffix}@${DOMAIN}`, hd: "otra.com.ar" })).toBe("WRONG_DOMAIN");
      expect(await oauth("agentB", { sub: `sub-x-${suffix}`, email: emails.agentB, emailVerified: false })).toBe("UNVERIFIED_EMAIL");
      // Someone else's Workspace account (even if the person has its password).
      expect(await oauth("agentB", { sub: `sub-y-${suffix}`, email: emails.agentA })).toBe("EMAIL_MISMATCH");
      expect(await oauth("agentB", { sub: `sub-x-${suffix}`, email: emails.agentB, scope: "openid email" })).toBe("MISSING_SCOPE");
      expect(fake.revoked.length).toBeGreaterThanOrEqual(5);
      expect(await conn("agentB")).toBeUndefined();
      // One Google account cannot be linked to two CRM users.
      expect(await connect("agentA", `shared-${suffix}`)).toBe("CONNECTED");
      expect(await oauth("admin", { sub: `shared-${suffix}`, email: emails.admin })).toBe("ACCOUNT_TAKEN");
      // A different account while connected requires disconnecting first.
      expect(await connect("agentA", `another-${suffix}`)).toBe("OTHER_ACCOUNT");
      expect((await conn("agentA")).googleSub).toBe(`shared-${suffix}`);
      await disconnectGoogle(db, actor("agentA"), deps);
      expect(await readGoogleCalendarConfig({ GOOGLE_CALENDAR_ALLOWED_DOMAIN: DOMAIN, NEXT_PUBLIC_APP_URL: "http://x" })).toEqual({
        ok: false,
        missing: ["GOOGLE_CALENDAR_CLIENT_ID", "GOOGLE_CALENDAR_CLIENT_SECRET", "GOOGLE_CALENDAR_TOKEN_KEY"],
      });
    });

    it("reuses the same calendar on reconnect and keeps history on disconnect", async () => {
      if (!ready) return;
      expect(await connect("agentA")).toBe("CONNECTED");
      const calendarId = (await conn("agentA")).calendarId!;
      const id = await create("agentA");
      await confirm("agentA", id);
      await pushAppointmentNow(db, deps, id);
      expect((await row(id)).syncStatus).toBe("SYNCED");

      await disconnectGoogle(db, actor("agentA"), deps);
      const c = await conn("agentA");
      expect([c.status, c.refreshTokenSealed, c.accessTokenSealed, c.calendarId]).toEqual(["DISCONNECTED", null, null, calendarId]);
      expect(fake.revoked.length).toBe(1);
      expect(await row(id)).toBeTruthy();
      expect((await row(id)).syncStatus).toBe("SYNCED");

      // New confirmed work while disconnected stays CRM-only.
      const local = await create("agentA");
      await confirm("agentA", local);
      expect((await row(local)).syncStatus).toBe("LOCAL_ONLY");

      // Reconnect: same calendar, nothing duplicated, pending work goes out.
      fake.calendars.set(calendarId, fake.calendars.get(calendarId) ?? new Map());
      expect(await connect("agentA")).toBe("CONNECTED");
      expect((await conn("agentA")).calendarId).toBe(calendarId);
      expect(fake.count("createCalendar")).toBe(1);
      await runCalendarSyncOnce(db, deps);
      expect((await row(local)).syncStatus).toBe("SYNCED");
      expect(fake.liveEvents(calendarId).length).toBeGreaterThanOrEqual(1);
    });

    it("moves to 'requires reconnection' when Google revokes access", async () => {
      if (!ready) return;
      await connect("agentA");
      const id = await create("agentA");
      await confirm("agentA", id);
      fake.revokeAll();
      await db.update(googleCalendarConnections).set({ accessTokenExpiresAt: new Date(0) }).where(eq(googleCalendarConnections.userId, u.agentA));
      await pushAppointmentNow(db, deps, id);
      const c = await conn("agentA");
      expect([c.status, c.refreshTokenSealed]).toEqual(["NEEDS_RECONNECT", null]);
      expect((await row(id)).syncStatus).toBe("NEEDS_RECONNECT");
      await disconnectGoogle(db, actor("agentA"), deps);
    });

    it("keeps syncing readable connections and leaves an undecryptable one intact with a recoverable error", async () => {
      if (!ready) return;
      await connect("agentA");
      await connect("agentB");
      const a = await create("agentA");
      await confirm("agentA", a);
      const b = await create("agentB", { leadId: leadB });
      await confirm("agentB", b);
      const original = await conn("agentB");
      // Ciphertexts this server's key cannot open (as after a key mix-up or corrupted data).
      const foreignKey = Buffer.alloc(32, 5).toString("base64");
      const unreadable = { refreshTokenSealed: seal("1//other-refresh", foreignKey), accessTokenSealed: seal("other-access", foreignKey) };
      await db.update(googleCalendarConnections).set(unreadable).where(eq(googleCalendarConnections.id, original.id));

      await runCalendarSyncOnce(db, deps);
      // The readable connection keeps syncing.
      expect((await row(a)).syncStatus).toBe("SYNCED");
      expect(fake.liveEvents((await conn("agentA")).calendarId!)).toHaveLength(1);
      // The other one keeps every piece of data and shows a recoverable configuration error.
      expect(await conn("agentB")).toMatchObject({
        ...unreadable,
        status: "ACTIVE",
        googleSub: original.googleSub,
        calendarId: original.calendarId,
        lastError: CREDENTIALS_UNREADABLE_MESSAGE,
      });
      expect(await row(b)).toMatchObject({ status: "CONFIRMED", syncStatus: "ERROR", syncError: CREDENTIALS_UNREADABLE_MESSAGE });
      expect((await links(b)).map((l) => [l.state, l.attempts])).toEqual([["PENDING", 0]]);
      expect(fake.liveEvents(original.calendarId!)).toHaveLength(0);
      expect((await connectionView(db, actor("agentB"), true)).status).toBe("ACTIVE");

      // Neither repeated passes, the app's immediate push nor an availability check discard it,
      // and the failure never consumes attempts (it cannot end in a terminal error by itself).
      for (let i = 1; i <= 15; i++) {
        clock = i * 10 * 60_000;
        await runCalendarSyncOnce(db, deps);
      }
      await pushAppointmentNow(db, deps, b);
      await db
        .update(googleCalendarConnections)
        .set({ freeBusyEnabled: true, scopes: `${original.scopes} ${SCOPE_FREEBUSY}` })
        .where(eq(googleCalendarConnections.id, original.id));
      expect((await checkAvailability(actor("agentB"), { appointmentId: b }, deps)).google).toBe("UNKNOWN");
      expect(await conn("agentB")).toMatchObject({ ...unreadable, status: "ACTIVE", lastError: CREDENTIALS_UNREADABLE_MESSAGE });
      expect((await links(b)).map((l) => [l.state, l.attempts])).toEqual([["PENDING", 0]]);
      expect(fake.revoked).toHaveLength(0);

      // Once the configuration is fixed (readable ciphertexts again) it recovers on its own.
      await db
        .update(googleCalendarConnections)
        .set({ refreshTokenSealed: original.refreshTokenSealed, accessTokenSealed: original.accessTokenSealed })
        .where(eq(googleCalendarConnections.id, original.id));
      clock = 200 * 60_000;
      await runCalendarSyncOnce(db, deps);
      expect((await row(b)).syncStatus).toBe("SYNCED");
      expect(fake.liveEvents(original.calendarId!)).toHaveLength(1);
      expect((await conn("agentB")).lastError).toBeNull();
      await disconnectGoogle(db, actor("agentA"), deps);
      await disconnectGoogle(db, actor("agentB"), deps);
    });

    it("stops without changes on a key mismatch and resets tokens only after a counted confirmation", async () => {
      if (!ready) return;
      await connect("agentA");
      const id = await create("agentA");
      await confirm("agentA", id);
      const before = await conn("agentA");
      const rotatedKey = Buffer.alloc(32, 9).toString("base64");
      const rotated: GoogleDeps = { ...deps, config: { ...deps.config, tokenKey: rotatedKey } };

      await expect(runCalendarSyncOnce(db, rotated)).rejects.toBeInstanceOf(TokenKeyMismatchError);
      expect(await conn("agentA")).toMatchObject({ status: "ACTIVE", refreshTokenSealed: before.refreshTokenSealed, lastError: null });
      expect((await row(id)).syncStatus).toBe("PENDING");
      expect(fake.count("insertEvent")).toBe(0);

      // The report is read-only.
      const report = await inspectTokenKey(db, rotatedKey);
      expect(report.unreadable.map((c) => c.connectionId)).toContain(before.id);
      expect((await conn("agentA")).refreshTokenSealed).toBe(before.refreshTokenSealed);
      // A confirmation that does not match the affected count changes nothing.
      await expect(acceptNewTokenKey(db, rotatedKey, report.unreadable.length + 1)).rejects.toBeInstanceOf(TokenKeyConfirmationError);
      expect((await conn("agentA")).refreshTokenSealed).toBe(before.refreshTokenSealed);

      expect(await acceptNewTokenKey(db, rotatedKey, report.unreadable.length)).toBe(report.unreadable.length);
      const c = await conn("agentA");
      expect([c.status, c.refreshTokenSealed, c.accessTokenSealed]).toEqual(["NEEDS_RECONNECT", null, null]);
      // Only the unreadable ciphertexts go: account, calendar, appointment, outbox and history stay.
      expect([c.id, c.googleSub, c.googleEmail, c.calendarId]).toEqual([before.id, before.googleSub, before.googleEmail, before.calendarId]);
      expect(await row(id)).toMatchObject({ status: "CONFIRMED", syncStatus: "NEEDS_RECONNECT" });
      expect(await links(id)).toHaveLength(1);
      expect((await getAppointmentDetail(actor("agentA"), id)).history.length).toBeGreaterThan(0);

      // Reconnecting under the new key reuses the calendar and sends the pending appointment.
      deps = rotated;
      expect(await connect("agentA")).toBe("CONNECTED");
      expect((await conn("agentA")).calendarId).toBe(before.calendarId);
      await runCalendarSyncOnce(db, deps);
      expect((await row(id)).syncStatus).toBe("SYNCED");
      await disconnectGoogle(db, actor("agentA"), deps);
    });
  });

  // ── CRM → Google ──────────────────────────────────────────────────────────

  describe("CRM to Google", () => {
    it("keeps proposals CRM-only and syncs confirmed appointments with private data excluded", async () => {
      if (!ready) return;
      await connect("agentA");
      const calendarId = (await conn("agentA")).calendarId!;
      const id = await create("agentA");
      expect((await row(id)).syncStatus).toBe("LOCAL_ONLY");
      expect(await links(id)).toHaveLength(0);
      await runCalendarSyncOnce(db, deps);
      expect(fake.count("insertEvent")).toBe(0);

      await confirm("agentA", id);
      expect((await row(id)).syncStatus).toBe("PENDING");
      await runCalendarSyncOnce(db, deps);
      expect((await row(id)).syncStatus).toBe("SYNCED");
      const [event] = fake.liveEvents(calendarId);
      expect(event.summary).toBe(`Llamada cotización ${suffix}`);
      expect(event.start?.dateTime).toBe((await row(id)).startsAt.toISOString());
      expect(event.description).toContain(`https://crm.example/admin/agenda/${id}`);
      const sent = JSON.stringify(fake.calls.filter((c) => c.body));
      expect(sent).not.toContain("NOTA-INTERNA-SECRETA");
      expect(sent).not.toContain("Ana");
      expect(sent).not.toMatch(/54911/);
      expect(sent).not.toContain("attendees");
      expect(sent).not.toContain("/fichas/");
      await disconnectGoogle(db, actor("agentA"), deps);
    });

    it("reschedules with If-Match, cancels in Google and keeps CRM history", async () => {
      if (!ready) return;
      await connect("agentA");
      const calendarId = (await conn("agentA")).calendarId!;
      const id = await create("agentA");
      await confirm("agentA", id);
      await pushAppointmentNow(db, deps, id);
      const [link] = await links(id);
      await updateAppointment(actor("agentA"), id, edit(id, (await row(id)).version, { startTime: "15:00", endTime: "16:30" }));
      await pushAppointmentNow(db, deps, id);
      const update = fake.calls.find((c) => c.method === "updateEvent")!;
      expect(update.ifMatch).toBe(link.etag);
      expect(fake.event(calendarId, link.eventId)?.start?.dateTime).toBe((await row(id)).startsAt.toISOString());

      await changeAppointmentStatus(actor("agentA"), id, { status: "CANCELLED", version: (await row(id)).version }, now());
      await pushAppointmentNow(db, deps, id);
      expect(fake.event(calendarId, link.eventId)?.status).toBe("cancelled");
      const a = await row(id);
      expect([a.status, a.cancelSource, a.syncStatus]).toEqual(["CANCELLED", "CRM", "SYNCED"]);
      const detail = await getAppointmentDetail(actor("agentA"), id);
      expect(detail.history.map((h) => h.type)).toEqual(expect.arrayContaining(["appointment_created", "appointment_status", "appointment_updated"]));
      await disconnectGoogle(db, actor("agentA"), deps);
    });

    it("moves the event when the responsible changes", async () => {
      if (!ready) return;
      await connect("agentA");
      await connect("agentB");
      const [calA, calB] = [(await conn("agentA")).calendarId!, (await conn("agentB")).calendarId!];
      const id = await create("manager", { assignedToId: u.agentA });
      await confirm("manager", id);
      await runCalendarSyncOnce(db, deps);
      expect(fake.liveEvents(calA)).toHaveLength(1);
      await updateAppointment(actor("manager"), id, edit(id, (await row(id)).version, { assignedToId: u.agentB, leadId: leadB }));
      await runCalendarSyncOnce(db, deps);
      expect(fake.liveEvents(calA)).toHaveLength(0);
      expect(fake.liveEvents(calB)).toHaveLength(1);
      expect((await row(id)).syncStatus).toBe("SYNCED");
      await disconnectGoogle(db, actor("agentA"), deps);
      await disconnectGoogle(db, actor("agentB"), deps);
    });

    it("never duplicates on double click, concurrent workers or lost responses", async () => {
      if (!ready) return;
      await connect("agentA");
      const calendarId = (await conn("agentA")).calendarId!;
      const payload = form();
      const [a, b] = await Promise.all([createAppointment(actor("agentA"), payload), createAppointment(actor("agentA"), payload)]);
      expect(a.id).toBe(b.id);
      expect([a.created, b.created].filter(Boolean)).toHaveLength(1);
      await confirm("agentA", a.id);
      await Promise.all([pushAppointmentNow(db, deps, a.id), pushAppointmentNow(db, deps, a.id), runCalendarSyncOnce(db, deps)]);
      expect(fake.count("insertEvent")).toBe(1);

      // Google created the event but the response was lost.
      const lost = await create("agentA");
      await confirm("agentA", lost);
      fake.lostResponses.set("insertEvent", 1);
      await pushAppointmentNow(db, deps, lost);
      expect((await row(lost)).syncStatus).toBe("PENDING");
      clock = 10 * 60_000;
      await runCalendarSyncOnce(db, deps);
      expect((await row(lost)).syncStatus).toBe("SYNCED");
      expect(fake.liveEvents(calendarId)).toHaveLength(2);
      await disconnectGoogle(db, actor("agentA"), deps);
    });

    it("retries quota and server errors with backoff and never shows them as synced", async () => {
      if (!ready) return;
      await connect("agentA");
      const id = await create("agentA");
      await confirm("agentA", id);
      fake.fail("insertEvent", new GoogleApiError("RATE_LIMIT", 403, "rateLimitExceeded"));
      await pushAppointmentNow(db, deps, id);
      let [link] = await links(id);
      expect([link.state, link.attempts]).toEqual(["PENDING", 1]);
      expect(link.nextAttemptAt.getTime()).toBeGreaterThan(Date.now());
      expect((await row(id)).syncStatus).toBe("PENDING");
      // Not due yet: the worker leaves it alone.
      await runCalendarSyncOnce(db, deps);
      expect(fake.count("insertEvent")).toBe(1);
      // Persistent failure ends in a visible error.
      fake.fail("insertEvent", new GoogleApiError("SERVER", 503), 20);
      for (let i = 1; i <= 12; i++) {
        clock = i * 2 * 3600_000;
        await runCalendarSyncOnce(db, deps);
      }
      [link] = await links(id);
      expect(link.state).toBe("ERROR");
      const a = await row(id);
      expect(a.syncStatus).toBe("ERROR");
      expect(a.syncError).toContain("Google no respondió");
      // Explicit retry succeeds once Google is back.
      fake.failures.clear();
      await retryAppointmentSync(actor("agentA"), id, now());
      await runCalendarSyncOnce(db, deps);
      expect((await row(id)).syncStatus).toBe("SYNCED");
      await disconnectGoogle(db, actor("agentA"), deps);
    });

    it("detects a deleted calendar and recreates it only on request", async () => {
      if (!ready) return;
      await connect("agentA");
      const old = (await conn("agentA")).calendarId!;
      const id = await create("agentA");
      await confirm("agentA", id);
      await pushAppointmentNow(db, deps, id);
      fake.deleteCalendar(old);
      await updateAppointment(actor("agentA"), id, edit(id, (await row(id)).version, { title: "Llamada con cambio" }));
      await pushAppointmentNow(db, deps, id);
      expect((await conn("agentA")).calendarState).toBe("MISSING");
      expect((await row(id)).syncStatus).toBe("NEEDS_RECONNECT");
      expect(fake.count("createCalendar")).toBe(1);
      await recreateCrmCalendar(db, actor("agentA"), deps);
      const fresh = (await conn("agentA")).calendarId!;
      expect(fresh).not.toBe(old);
      await runCalendarSyncOnce(db, deps);
      expect(fake.liveEvents(fresh).map((e) => e.summary)).toEqual(["Llamada con cambio"]);
      expect((await row(id)).syncStatus).toBe("SYNCED");
      await disconnectGoogle(db, actor("agentA"), deps);
    });
  });

  // ── Google → CRM ──────────────────────────────────────────────────────────

  describe("Google to CRM", () => {
    async function synced(overrides: Record<string, unknown> = {}) {
      await connect("agentA");
      const calendarId = (await conn("agentA")).calendarId!;
      const id = await create("agentA", overrides);
      await confirm("agentA", id);
      await runCalendarSyncOnce(db, deps);
      const [link] = await links(id);
      return { id, calendarId, eventId: link.eventId };
    }

    it("applies time, title and location changes once, without loops", async () => {
      if (!ready) return;
      const { id, calendarId, eventId } = await synced();
      const before = await row(id);
      const start = new Date(before.startsAt.getTime() + 2 * 3600_000).toISOString();
      const end = new Date(before.endsAt.getTime() + 2 * 3600_000).toISOString();
      fake.userEdit(calendarId, eventId, { start: { dateTime: start }, end: { dateTime: end }, summary: "Llamada movida", location: "Otra dirección", attendees: [] } as never);
      const personal = fake.userCreate(calendarId, { summary: "Turno médico", start: { dateTime: start }, end: { dateTime: end } });
      clock = 6 * 60_000;
      await runCalendarSyncOnce(db, deps);
      const a = await row(id);
      expect([a.startsAt.toISOString(), a.title, a.location, a.version]).toEqual([start, "Llamada movida", "Otra dirección", before.version + 1]);
      // Google never touches responsible, links, notes or status.
      expect([a.assignedToId, a.contactId, a.leadId, a.notes, a.status]).toEqual([before.assignedToId, before.contactId, before.leadId, before.notes, "CONFIRMED"]);
      expect(a.syncStatus).toBe("SYNCED");
      // Personal events are not imported.
      expect(await db.select().from(appointments).where(eq(appointments.title, "Turno médico"))).toHaveLength(0);
      expect(fake.event(calendarId, personal)?.summary).toBe("Turno médico");
      // No echo: the next passes neither write to Google nor change the CRM.
      const writes = fake.count("updateEvent") + fake.count("insertEvent");
      clock = 12 * 60_000;
      await runCalendarSyncOnce(db, deps);
      clock = 18 * 60_000;
      await runCalendarSyncOnce(db, deps);
      expect(fake.count("updateEvent") + fake.count("insertEvent")).toBe(writes);
      expect((await row(id)).version).toBe(a.version);
      await disconnectGoogle(db, actor("agentA"), deps);
    });

    it("lets the CRM win a concurrent edit and records the discarded Google values", async () => {
      if (!ready) return;
      const { id, calendarId, eventId } = await synced();
      await updateAppointment(actor("agentA"), id, edit(id, (await row(id)).version, { title: "Cambio en el CRM" }));
      fake.userEdit(calendarId, eventId, { summary: "Cambio en Google" });
      await runCalendarSyncOnce(db, deps);
      expect((await row(id)).title).toBe("Cambio en el CRM");
      expect(fake.event(calendarId, eventId)?.summary).toBe("Cambio en el CRM");
      const detail = await getAppointmentDetail(actor("agentA"), id);
      const conflict = detail.history.find((h) => h.type === "appointment_google_conflict");
      expect(conflict?.description).toContain("Cambio en Google");
      await disconnectGoogle(db, actor("agentA"), deps);
    });

    const conflicts = async (id: string) =>
      (await getAppointmentDetail(actor("agentA"), id)).history.filter((h) => h.type === "appointment_google_conflict");

    it("keeps reminders, guests, the user's notes and other Google fields when the CRM reschedules or retitles", async () => {
      if (!ready) return;
      const { id, calendarId, eventId } = await synced();
      const original = fake.event(calendarId, eventId)!;
      const own = {
        reminders: { useDefault: false, overrides: [{ method: "popup", minutes: 90 }, { method: "email", minutes: 1440 }] },
        attendees: [{ email: "socio@onlinesalud.com.ar", responseStatus: "accepted" }],
        description: `${original.description}\nLlevar llaves del portero.`,
        colorId: "11",
        transparency: "transparent",
        extendedProperties: { private: { ...original.extendedProperties!.private, otraApp: "y" }, shared: { otraApp: "x" } },
      };
      fake.userEdit(calendarId, eventId, own);
      clock = 6 * 60_000;
      await runCalendarSyncOnce(db, deps);
      const before = await row(id);
      expect([before.syncStatus, before.title]).toEqual(["SYNCED", `Llamada cotización ${suffix}`]);
      const untouched = () => {
        const e = fake.event(calendarId, eventId)!;
        return [e.reminders, e.attendees, e.colorId, e.transparency, e.extendedProperties?.shared, e.extendedProperties?.private?.otraApp];
      };
      const expected = [own.reminders, own.attendees, "11", "transparent", { otraApp: "x" }, "y"];

      // Reschedule.
      await updateAppointment(actor("agentA"), id, edit(id, before.version, { startTime: "15:00", endTime: "16:30" }));
      await pushAppointmentNow(db, deps, id);
      const moved = await row(id);
      expect([fake.event(calendarId, eventId)!.start?.dateTime, fake.event(calendarId, eventId)!.end?.dateTime]).toEqual([
        moved.startsAt.toISOString(),
        moved.endsAt.toISOString(),
      ]);
      expect(fake.event(calendarId, eventId)!.description).toBe(own.description);
      expect(untouched()).toEqual(expected);

      // New title and type: only the CRM line of the description follows.
      await updateAppointment(actor("agentA"), id, edit(id, moved.version, { startTime: "15:00", endTime: "16:30", title: "Reunión con el titular", type: "MEETING" }));
      await pushAppointmentNow(db, deps, id);
      const renamed = fake.event(calendarId, eventId)!;
      expect(renamed.summary).toBe("Reunión con el titular");
      expect(renamed.description).toBe(own.description.replace("Llamada · Confirmada", "Reunión · Confirmada"));
      expect(renamed.extendedProperties?.private).toMatchObject({ crmAppointmentId: id, crmVersion: String((await row(id)).version) });
      expect(untouched()).toEqual(expected);
      expect((await row(id)).syncStatus).toBe("SYNCED");

      // The CRM never adds guests: each write carried exactly the ones the user had, and created events carry none.
      const updates = fake.calls.filter((c) => c.method === "updateEvent");
      expect(updates).toHaveLength(2);
      for (const u of updates) expect((u.body as { attendees?: unknown }).attendees).toEqual(own.attendees);
      expect(fake.calls.filter((c) => c.method === "insertEvent").some((c) => JSON.stringify(c.body).includes("attendees"))).toBe(false);
      // Google only changed fields the CRM does not manage: nothing was discarded.
      expect(await conflicts(id)).toHaveLength(0);
      await disconnectGoogle(db, actor("agentA"), deps);
    });

    it("re-reads when Google changes between our read and write, and reports only real title/time/location conflicts", async () => {
      if (!ready) return;
      const { id, calendarId, eventId } = await synced();
      const reminders = { useDefault: false, overrides: [{ method: "popup", minutes: 5 }] };
      await updateAppointment(actor("agentA"), id, edit(id, (await row(id)).version, { title: "Cambio en el CRM" }));
      fake.beforeUpdate = () => {
        fake.beforeUpdate = null;
        fake.userEdit(calendarId, eventId, { reminders });
      };
      await pushAppointmentNow(db, deps, id);
      expect([fake.event(calendarId, eventId)!.summary, fake.event(calendarId, eventId)!.reminders]).toEqual(["Cambio en el CRM", reminders]);
      expect(fake.count("updateEvent")).toBe(2);
      expect((await row(id)).syncStatus).toBe("SYNCED");
      expect(await conflicts(id)).toHaveLength(0);

      // A title written in Google while a CRM change was pending is overwritten, but never silently.
      await updateAppointment(actor("agentA"), id, edit(id, (await row(id)).version, { title: "Segundo cambio en el CRM" }));
      fake.userEdit(calendarId, eventId, { summary: "Título puesto en Google" });
      await pushAppointmentNow(db, deps, id);
      expect([fake.event(calendarId, eventId)!.summary, fake.event(calendarId, eventId)!.reminders]).toEqual(["Segundo cambio en el CRM", reminders]);
      const found = await conflicts(id);
      expect(found).toHaveLength(1);
      expect(found[0].description).toContain("Título puesto en Google");
      await disconnectGoogle(db, actor("agentA"), deps);
    });

    it("does not report a reminders-only Google edit as a conflict when polling finds it first", async () => {
      if (!ready) return;
      const { id, calendarId, eventId } = await synced();
      await updateAppointment(actor("agentA"), id, edit(id, (await row(id)).version, { title: "Cambio en el CRM" }));
      fake.fail("getEvent", new GoogleApiError("SERVER", 503), 5);
      await pushAppointmentNow(db, deps, id);
      const reminders = { useDefault: false, overrides: [{ method: "popup", minutes: 45 }] };
      fake.userEdit(calendarId, eventId, { reminders });
      clock = 6 * 60_000;
      await runCalendarSyncOnce(db, deps);
      expect(fake.event(calendarId, eventId)!.summary).toBe(`Llamada cotización ${suffix}`);
      expect(await conflicts(id)).toHaveLength(0);
      fake.failures.clear();
      clock = 12 * 60_000;
      await runCalendarSyncOnce(db, deps);
      expect([fake.event(calendarId, eventId)!.summary, fake.event(calendarId, eventId)!.reminders]).toEqual(["Cambio en el CRM", reminders]);
      expect((await row(id)).syncStatus).toBe("SYNCED");
      expect(await conflicts(id)).toHaveLength(0);
      await disconnectGoogle(db, actor("agentA"), deps);
    });

    it("applies a Google cancellation but never marks an appointment as done", async () => {
      if (!ready) return;
      const { id, calendarId, eventId } = await synced();
      fake.userDelete(calendarId, eventId);
      clock = 6 * 60_000;
      await runCalendarSyncOnce(db, deps);
      const a = await row(id);
      expect([a.status, a.cancelSource, a.outcome]).toEqual(["CANCELLED", "GOOGLE", null]);
      expect((await getAppointmentDetail(actor("agentA"), id)).history.some((h) => h.type === "appointment_cancelled_google")).toBe(true);

      // Closed appointments are not rescheduled from Google.
      const done = await create("agentA");
      await confirm("agentA", done);
      await runCalendarSyncOnce(db, deps);
      await changeAppointmentStatus(actor("agentA"), done, { status: "DONE", version: (await row(done)).version }, new Date(Date.now() + 30 * 86_400_000));
      clock = 12 * 60_000;
      await runCalendarSyncOnce(db, deps);
      const [link] = await links(done);
      fake.userEdit(calendarId, link.eventId, { summary: "Editado en Google" });
      clock = 18 * 60_000;
      await runCalendarSyncOnce(db, deps);
      const d = await row(done);
      expect([d.status, d.title]).toEqual(["DONE", `Llamada cotización ${suffix}`]);
      await disconnectGoogle(db, actor("agentA"), deps);
    });

    it("flags recurring and all-day conversions instead of converting silently", async () => {
      if (!ready) return;
      const { id, calendarId, eventId } = await synced();
      fake.userEdit(calendarId, eventId, { recurrence: ["RRULE:FREQ=WEEKLY"] });
      clock = 6 * 60_000;
      await runCalendarSyncOnce(db, deps);
      expect((await row(id)).syncStatus).toBe("UNSUPPORTED");
      // A CRM edit does not overwrite the recurring event behind the user's back.
      await updateAppointment(actor("agentA"), id, edit(id, (await row(id)).version, { title: "Cambio local" }));
      clock = 12 * 60_000;
      await runCalendarSyncOnce(db, deps);
      expect(fake.event(calendarId, eventId)?.recurrence).toEqual(["RRULE:FREQ=WEEKLY"]);
      // Explicit restore from the CRM.
      await retryAppointmentSync(actor("agentA"), id, now());
      await runCalendarSyncOnce(db, deps);
      expect(fake.event(calendarId, eventId)?.recurrence).toBeUndefined();
      expect((await row(id)).syncStatus).toBe("SYNCED");

      await disconnectGoogle(db, actor("agentA"), deps);
      await db.delete(googleCalendarConnections).where(eq(googleCalendarConnections.organizationId, orgId));
      clock = 0;
      const allDay = await synced();
      fake.userEdit(allDay.calendarId, allDay.eventId, { start: { date: day(5) }, end: { date: day(6) } });
      clock = 6 * 60_000;
      await runCalendarSyncOnce(db, deps);
      expect((await row(allDay.id)).syncStatus).toBe("UNSUPPORTED");
      expect((await row(allDay.id)).startsAt.toISOString()).not.toContain("T00:00:00");
      await disconnectGoogle(db, actor("agentA"), deps);
    });

    it("recovers from an expired sync token with a full resync and paginates", async () => {
      if (!ready) return;
      const { id, calendarId, eventId } = await synced();
      fake.pageSize = 1;
      fake.userCreate(calendarId, { summary: "Personal 1", start: { dateTime: new Date().toISOString() }, end: { dateTime: new Date(Date.now() + 3600_000).toISOString() } });
      fake.userEdit(calendarId, eventId, { location: "Nueva ubicación" });
      fake.expiredSyncTokens = true;
      clock = 10 * 60_000;
      const summary = await runCalendarSyncOnce(db, deps);
      expect(summary.fullResyncs).toBe(1);
      expect((await row(id)).location).toBe("Nueva ubicación");
      expect((await conn("agentA")).syncToken).toMatch(/^sync-/);
      await disconnectGoogle(db, actor("agentA"), deps);
    });

    it("picks up Google changes by polling when push notifications are lost, without silent overwrites", async () => {
      if (!ready) return;
      deps = { ...deps, config: { ...TEST_CONFIG, webhookUrl: "https://crm.example/api/webhooks/google-calendar" } };
      const { id, calendarId, eventId } = await synced();
      expect(fake.channels).toHaveLength(1);
      const before = await row(id);
      fake.userEdit(calendarId, eventId, { location: "Cambio sin aviso" });
      // The notification never arrives (nothing calls the webhook handler).
      clock = 10 * 60_000;
      await runCalendarSyncOnce(db, deps);
      expect((await row(id)).location).toBe(before.location);
      // The fallback poll (30 minutes while a channel is live) still brings the change.
      clock = 31 * 60_000;
      await runCalendarSyncOnce(db, deps);
      expect((await row(id)).location).toBe("Cambio sin aviso");
      expect((await getAppointmentDetail(actor("agentA"), id)).history.some((h) => h.type === "appointment_updated_google")).toBe(true);

      // A form opened before that change cannot overwrite it: the stale version is rejected.
      await expect(updateAppointment(actor("agentA"), id, edit(id, before.version, { location: "Valor viejo del formulario" }))).rejects.toBeInstanceOf(
        AgendaConflictError
      );
      expect((await row(id)).location).toBe("Cambio sin aviso");
      await disconnectGoogle(db, actor("agentA"), deps);
    });

    it("polls every 5 minutes when the push channel cannot be created", async () => {
      if (!ready) return;
      deps = { ...deps, config: { ...TEST_CONFIG, webhookUrl: "https://crm.example/api/webhooks/google-calendar" } };
      fake.fail("watchEvents", new GoogleApiError("FORBIDDEN", 403, "pushNotSupportedForRequestedResource"), 50);
      const { id, calendarId, eventId } = await synced();
      expect(fake.channels).toHaveLength(0);
      fake.userEdit(calendarId, eventId, { location: "Cambio sin canal" });
      clock = 6 * 60_000;
      await runCalendarSyncOnce(db, deps);
      expect((await row(id)).location).toBe("Cambio sin canal");
      await disconnectGoogle(db, actor("agentA"), deps);
    });

    it("renews push channels before expiry and authenticates notifications", async () => {
      if (!ready) return;
      deps = { ...deps, config: { ...TEST_CONFIG, webhookUrl: "https://crm.example/api/webhooks/google-calendar" } };
      await connect("agentA");
      await runCalendarSyncOnce(db, deps);
      expect(fake.channels).toHaveLength(1);
      const first = fake.channels[0];
      const c = await conn("agentA");
      expect(c.channelTokenHash).not.toContain(first.token);
      const headers = { channelId: first.id, token: first.token, resourceId: first.resourceId, state: "exists" };
      expect(await handleCalendarNotification(db, { ...headers, token: "forged" })).toBe("ignored");
      expect(await handleCalendarNotification(db, { ...headers, resourceId: "other" })).toBe("ignored");
      expect(await handleCalendarNotification(db, { ...headers, state: "sync" })).toBe("ignored");
      expect(await handleCalendarNotification(db, headers)).toBe("scheduled");
      // Six and a half days later the channel is renewed with a new id and the old one stopped.
      clock = 6.5 * 86_400_000;
      await runCalendarSyncOnce(db, deps);
      expect(fake.channels).toHaveLength(2);
      expect(fake.channels[1].id).not.toBe(first.id);
      expect(first.stopped).toBe(true);
      expect(await handleCalendarNotification(db, headers)).toBe("ignored");
      await disconnectGoogle(db, actor("agentA"), deps);
    });
  });

  // ── Availability, notifications, valuations ──────────────────────────────

  describe("availability and side effects", () => {
    it("distinguishes free, busy and unknown without revealing event details", async () => {
      if (!ready) return;
      const id = await create("agentA", { date: day(60) });
      const second = await create("agentA", { date: day(60), startTime: "10:30", endTime: "12:00" });
      expect((await checkAvailability(actor("agentA"), { appointmentId: id }, null)).google).toBe("NOT_CONFIGURED");
      expect((await checkAvailability(actor("agentA"), { appointmentId: id }, deps)).crmOverlaps.map((o) => o.id)).toContain(second);
      await connect("agentA");
      expect((await checkAvailability(actor("agentA"), { appointmentId: id }, deps)).google).toBe("NOT_SHARED");
      expect(await oauth("agentA", { sub: `sub-agentA-${suffix}`, email: emails.agentA, scope: `openid email https://www.googleapis.com/auth/calendar.app.created ${SCOPE_FREEBUSY}` }, "FREEBUSY")).toBe("FREEBUSY_ENABLED");
      expect((await checkAvailability(actor("manager"), { appointmentId: id }, deps)).google).toBe("FREE");
      const a = await row(id);
      fake.busy.set(emails.agentA, [{ start: a.startsAt.toISOString(), end: a.endsAt.toISOString() }]);
      const busy = await checkAvailability(actor("agentA"), { appointmentId: id }, deps);
      expect(busy.google).toBe("BUSY");
      expect(JSON.stringify(busy)).not.toMatch(/summary|description/);
      fake.fail("freeBusy", new GoogleApiError("SERVER", 500));
      expect((await checkAvailability(actor("agentA"), { appointmentId: id }, deps)).google).toBe("UNKNOWN");
      await expect(checkAvailability(actor("agentB"), { appointmentId: id }, deps)).rejects.toBeInstanceOf(AgendaAccessError);
      await disconnectGoogle(db, actor("agentA"), deps);
    });

    it("sends no invitations or client messages", async () => {
      if (!ready) return;
      await connect("agentA");
      const before = await db.select({ n: sql<number>`count(*)::int` }).from(messages);
      const id = await create("agentA");
      await confirm("agentA", id);
      await runCalendarSyncOnce(db, deps);
      const after = await db.select({ n: sql<number>`count(*)::int` }).from(messages);
      expect(after[0].n).toBe(before[0].n);
      expect(fake.calls.some((c) => JSON.stringify(c.body ?? {}).includes("attendees"))).toBe(false);
      await disconnectGoogle(db, actor("agentA"), deps);
    });

    it("keeps tasks separate: linking never completes or duplicates them", async () => {
      if (!ready) return;
      const [task] = await db.insert(tasks).values({ organizationId: orgId, leadId: leadA, assignedToId: u.agentA, title: "Llamar por cotización", type: "CALL" }).returning();
      const id = await create("agentA", { taskId: task.id });
      await confirm("agentA", id);
      await changeAppointmentStatus(actor("agentA"), id, { status: "DONE", version: (await row(id)).version }, new Date(Date.now() + 30 * 86_400_000));
      const [after] = await db.select().from(tasks).where(eq(tasks.id, task.id));
      expect(after.status).toBe("PENDING");
      expect(await db.select().from(tasks).where(and(eq(tasks.leadId, leadA), eq(tasks.title, "Llamar por cotización")))).toHaveLength(1);
      const [other] = await db.insert(tasks).values({ organizationId: orgId, leadId: leadB, assignedToId: u.agentB, title: "Ajena" }).returning();
      await expect(createAppointment(actor("agentA"), form({ taskId: other.id }))).rejects.toBeInstanceOf(AgendaAccessError);
    });
  });
});
