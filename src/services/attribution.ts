export interface TrackingSessionInput {
  visitorId: string;
  sessionId: string;
  landingUrl?: string | null;
  referrer?: string | null;
  utmSource?: string | null;
  utmMedium?: string | null;
  utmCampaign?: string | null;
  utmContent?: string | null;
  utmTerm?: string | null;
  gclid?: string | null;
  fbclid?: string | null;
  deviceType?: string | null;
  isFirstTouch?: boolean;
  touchAt?: Date;
}

export interface AttributionTouchFields {
  source?: string | null;
  medium?: string | null;
  campaign?: string | null;
  content?: string | null;
  term?: string | null;
  landingUrl?: string | null;
  referrer?: string | null;
  gclid?: string | null;
  fbclid?: string | null;
  touchAt?: Date | null;
}

export interface AttributionRecord {
  firstSource?: string | null;
  firstMedium?: string | null;
  firstCampaign?: string | null;
  firstContent?: string | null;
  firstTerm?: string | null;
  firstLandingUrl?: string | null;
  firstReferrer?: string | null;
  firstGclid?: string | null;
  firstFbclid?: string | null;
  firstTouchAt?: Date | null;
  lastSource?: string | null;
  lastMedium?: string | null;
  lastCampaign?: string | null;
  lastContent?: string | null;
  lastTerm?: string | null;
  lastLandingUrl?: string | null;
  lastReferrer?: string | null;
  lastGclid?: string | null;
  lastFbclid?: string | null;
  lastTouchAt?: Date | null;
  visitorId?: string | null;
  sessionId?: string | null;
  convertedAt?: Date | null;
}

function hasAttributionData(session: TrackingSessionInput): boolean {
  return Boolean(
    session.touchAt ||
      session.utmSource?.trim() ||
      session.utmMedium?.trim() ||
      session.utmCampaign?.trim() ||
      session.utmContent?.trim() ||
      session.utmTerm?.trim() ||
      session.landingUrl?.trim() ||
      session.referrer?.trim() ||
      session.gclid?.trim() ||
      session.fbclid?.trim()
  );
}

function sessionToTouch(
  session: TrackingSessionInput,
  options?: { defaultTouchAt?: boolean }
): AttributionTouchFields {
  const touchAt =
    session.touchAt ?? (options?.defaultTouchAt !== false ? new Date() : null);
  return {
    source: session.utmSource ?? null,
    medium: session.utmMedium ?? null,
    campaign: session.utmCampaign ?? null,
    content: session.utmContent ?? null,
    term: session.utmTerm ?? null,
    landingUrl: session.landingUrl ?? null,
    referrer: session.referrer ?? null,
    gclid: session.gclid ?? null,
    fbclid: session.fbclid ?? null,
    touchAt,
  };
}

function touchToFirstFields(touch: AttributionTouchFields): Partial<AttributionRecord> {
  return {
    firstSource: touch.source ?? null,
    firstMedium: touch.medium ?? null,
    firstCampaign: touch.campaign ?? null,
    firstContent: touch.content ?? null,
    firstTerm: touch.term ?? null,
    firstLandingUrl: touch.landingUrl ?? null,
    firstReferrer: touch.referrer ?? null,
    firstGclid: touch.gclid ?? null,
    firstFbclid: touch.fbclid ?? null,
    firstTouchAt: touch.touchAt ?? null,
  };
}

function touchToLastFields(touch: AttributionTouchFields): Partial<AttributionRecord> {
  return {
    lastSource: touch.source ?? null,
    lastMedium: touch.medium ?? null,
    lastCampaign: touch.campaign ?? null,
    lastContent: touch.content ?? null,
    lastTerm: touch.term ?? null,
    lastLandingUrl: touch.landingUrl ?? null,
    lastReferrer: touch.referrer ?? null,
    lastGclid: touch.gclid ?? null,
    lastFbclid: touch.fbclid ?? null,
    lastTouchAt: touch.touchAt ?? null,
  };
}

function isSet(value: string | Date | null | undefined): boolean {
  if (value == null) return false;
  if (typeof value === "string") return value.trim().length > 0;
  return true;
}

/**
 * Builds a fresh attribution record from a tracking session (first = last on conversion).
 */
export function buildAttributionFromSession(
  session: TrackingSessionInput
): AttributionRecord {
  const touch = sessionToTouch(session, { defaultTouchAt: true });
  return {
    ...touchToFirstFields(touch),
    ...touchToLastFields(touch),
    visitorId: session.visitorId,
    sessionId: session.sessionId,
    convertedAt: touch.touchAt ?? new Date(),
  };
}

/**
 * Merges incoming session data into an existing attribution row.
 * First-touch fields are never overwritten once set; last-touch always updates.
 */
export function mergeFirstLastTouch(
  existing: AttributionRecord,
  incoming: TrackingSessionInput
): AttributionRecord {
  const merged: AttributionRecord = { ...existing };

  if (!hasAttributionData(incoming)) {
    if (incoming.visitorId) merged.visitorId = incoming.visitorId;
    if (incoming.sessionId) merged.sessionId = incoming.sessionId;
    return merged;
  }

  const touch = sessionToTouch(incoming, { defaultTouchAt: false });
  const first = touchToFirstFields(touch);
  const last = touchToLastFields(touch);

  const firstKeys = [
    "firstSource",
    "firstMedium",
    "firstCampaign",
    "firstContent",
    "firstTerm",
    "firstLandingUrl",
    "firstReferrer",
    "firstGclid",
    "firstFbclid",
  ] as const;

  for (const key of firstKeys) {
    if (!isSet(existing[key]) && isSet(first[key])) {
      merged[key] = first[key] ?? null;
    }
  }

  if (!isSet(existing.firstTouchAt) && isSet(first.firstTouchAt)) {
    merged.firstTouchAt = first.firstTouchAt ?? null;
  }

  for (const [key, value] of Object.entries(last) as [
    keyof AttributionRecord,
    string | Date | null | undefined,
  ][]) {
    if (isSet(value)) {
      (merged as Record<string, unknown>)[key] = value;
    }
  }

  if (incoming.visitorId) merged.visitorId = incoming.visitorId;
  if (incoming.sessionId) merged.sessionId = incoming.sessionId;

  return merged;
}
