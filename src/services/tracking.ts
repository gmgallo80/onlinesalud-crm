import { and, eq } from "drizzle-orm";
import { trackingEvents, trackingSessions } from "@/db/schema";
import type { DbClient } from "@/db";
import type { TrackingEventType } from "@/types";
import { logger } from "@/lib/logger";
import type { TrackingSessionInput } from "./attribution";

export interface EnsureVisitorSessionResult {
  sessionId: string;
  visitorId: string;
  created: boolean;
  isFirstTouch: boolean;
}

export interface RecordEventInput {
  organizationId: string;
  sessionId: string;
  visitorId: string;
  eventType: TrackingEventType;
  leadId?: string | null;
  payload?: Record<string, unknown>;
  occurredAt?: Date;
}

export interface RecordEventResult {
  eventId: string;
}

/**
 * Finds or creates a tracking session by global sessionId.
 * Marks isFirstTouch when this visitor has no prior sessions in the org.
 */
export async function ensureVisitorSession(
  db: DbClient,
  orgId: string,
  input: TrackingSessionInput
): Promise<EnsureVisitorSessionResult> {
  const now = new Date();

  const existing = await db.query.trackingSessions.findFirst({
    where: eq(trackingSessions.sessionId, input.sessionId),
  });

  if (existing) {
    await db
      .update(trackingSessions)
      .set({
        lastSeenAt: now,
        landingUrl: input.landingUrl ?? existing.landingUrl,
        referrer: input.referrer ?? existing.referrer,
        utmSource: input.utmSource ?? existing.utmSource,
        utmMedium: input.utmMedium ?? existing.utmMedium,
        utmCampaign: input.utmCampaign ?? existing.utmCampaign,
        utmContent: input.utmContent ?? existing.utmContent,
        utmTerm: input.utmTerm ?? existing.utmTerm,
        gclid: input.gclid ?? existing.gclid,
        fbclid: input.fbclid ?? existing.fbclid,
        deviceType: existing.deviceType,
      })
      .where(eq(trackingSessions.id, existing.id));

    return {
      sessionId: existing.sessionId,
      visitorId: existing.visitorId,
      created: false,
      isFirstTouch: existing.isFirstTouch,
    };
  }

  const priorVisitorSession = await db.query.trackingSessions.findFirst({
    where: and(
      eq(trackingSessions.organizationId, orgId),
      eq(trackingSessions.visitorId, input.visitorId)
    ),
  });

  const isFirstTouch = !priorVisitorSession;

  await db.insert(trackingSessions).values({
    organizationId: orgId,
    visitorId: input.visitorId,
    sessionId: input.sessionId,
    landingUrl: input.landingUrl ?? null,
    referrer: input.referrer ?? null,
    utmSource: input.utmSource ?? null,
    utmMedium: input.utmMedium ?? null,
    utmCampaign: input.utmCampaign ?? null,
    utmContent: input.utmContent ?? null,
    utmTerm: input.utmTerm ?? null,
    gclid: input.gclid ?? null,
    fbclid: input.fbclid ?? null,
    deviceType: input.deviceType ?? null,
    isFirstTouch,
    startedAt: input.touchAt ?? now,
    lastSeenAt: now,
  });

  logger.debug("tracking.session.created", {
    orgId,
    sessionId: input.sessionId,
    visitorId: input.visitorId,
    isFirstTouch,
  });

  return {
    sessionId: input.sessionId,
    visitorId: input.visitorId,
    created: true,
    isFirstTouch,
  };
}

/**
 * Records a first-party tracking event and refreshes session lastSeenAt.
 */
export async function recordEvent(
  db: DbClient,
  input: RecordEventInput
): Promise<RecordEventResult> {
  const occurredAt = input.occurredAt ?? new Date();

  const [event] = await db
    .insert(trackingEvents)
    .values({
      organizationId: input.organizationId,
      sessionId: input.sessionId,
      visitorId: input.visitorId,
      eventType: input.eventType,
      leadId: input.leadId ?? null,
      payload: input.payload ?? {},
      occurredAt,
    })
    .returning({ id: trackingEvents.id });

  await db
    .update(trackingSessions)
    .set({ lastSeenAt: occurredAt })
    .where(eq(trackingSessions.sessionId, input.sessionId));

  return { eventId: event.id };
}
