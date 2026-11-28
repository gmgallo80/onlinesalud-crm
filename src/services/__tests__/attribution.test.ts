import { describe, expect, it } from "vitest";
import {
  buildAttributionFromSession,
  mergeFirstLastTouch,
  type AttributionRecord,
} from "../attribution";

const baseSession = {
  visitorId: "visitor-1",
  sessionId: "session-1",
  utmSource: "google",
  utmMedium: "cpc",
  utmCampaign: "spring-sale",
  landingUrl: "https://example.com/landing",
  referrer: "https://google.com",
  gclid: "gclid-abc",
  touchAt: new Date("2026-01-15T10:00:00Z"),
};

describe("buildAttributionFromSession", () => {
  it("maps session UTM fields to first and last touch", () => {
    const result = buildAttributionFromSession(baseSession);

    expect(result.firstSource).toBe("google");
    expect(result.firstMedium).toBe("cpc");
    expect(result.firstCampaign).toBe("spring-sale");
    expect(result.lastSource).toBe("google");
    expect(result.lastMedium).toBe("cpc");
    expect(result.lastCampaign).toBe("spring-sale");
    expect(result.firstGclid).toBe("gclid-abc");
    expect(result.visitorId).toBe("visitor-1");
    expect(result.sessionId).toBe("session-1");
    expect(result.convertedAt).toEqual(baseSession.touchAt);
  });
});

describe("mergeFirstLastTouch", () => {
  it("never overwrites first-touch fields once set", () => {
    const existing: AttributionRecord = {
      firstSource: "google",
      firstMedium: "cpc",
      firstCampaign: "original-campaign",
      firstTouchAt: new Date("2026-01-01T00:00:00Z"),
      lastSource: "google",
      lastCampaign: "original-campaign",
      visitorId: "visitor-1",
      sessionId: "session-old",
    };

    const merged = mergeFirstLastTouch(existing, {
      visitorId: "visitor-1",
      sessionId: "session-new",
      utmSource: "facebook",
      utmMedium: "paid",
      utmCampaign: "retargeting",
      touchAt: new Date("2026-02-01T00:00:00Z"),
    });

    expect(merged.firstSource).toBe("google");
    expect(merged.firstMedium).toBe("cpc");
    expect(merged.firstCampaign).toBe("original-campaign");
    expect(merged.firstTouchAt).toEqual(existing.firstTouchAt);

    expect(merged.lastSource).toBe("facebook");
    expect(merged.lastMedium).toBe("paid");
    expect(merged.lastCampaign).toBe("retargeting");
    expect(merged.lastTouchAt).toEqual(new Date("2026-02-01T00:00:00Z"));
    expect(merged.sessionId).toBe("session-new");
  });

  it("fills first-touch from incoming when existing is empty", () => {
    const existing: AttributionRecord = {};

    const merged = mergeFirstLastTouch(existing, {
      visitorId: "v1",
      sessionId: "s1",
      utmSource: "organic",
      utmCampaign: "brand",
      touchAt: new Date("2026-03-01T00:00:00Z"),
    });

    expect(merged.firstSource).toBe("organic");
    expect(merged.firstCampaign).toBe("brand");
    expect(merged.firstTouchAt).toEqual(new Date("2026-03-01T00:00:00Z"));
    expect(merged.lastSource).toBe("organic");
    expect(merged.lastCampaign).toBe("brand");
  });

  it("preserves existing last-touch when incoming fields are empty", () => {
    const existing: AttributionRecord = {
      lastSource: "email",
      lastCampaign: "newsletter",
      lastTouchAt: new Date("2026-01-20T00:00:00Z"),
    };

    const merged = mergeFirstLastTouch(existing, {
      visitorId: "v1",
      sessionId: "s2",
    });

    expect(merged.lastSource).toBe("email");
    expect(merged.lastCampaign).toBe("newsletter");
    expect(merged.lastTouchAt).toEqual(existing.lastTouchAt);
  });
});
