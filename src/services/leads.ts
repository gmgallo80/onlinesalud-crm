import { and, eq } from "drizzle-orm";
import {
  attributions,
  campaigns,
  contacts,
  healthProviders,
  leads,
} from "@/db/schema";
import type { Database } from "@/db";
import { normalizeEmail } from "@/lib/email";
import { normalizePhone } from "@/lib/utils";
import { logger } from "@/lib/logger";
import type { FamilyMember, IncomeType, Timeline } from "@/types";
import { normalizeFamilyGroup } from "@/features/leads/family-group";
import {
  buildAttributionFromSession,
  type TrackingSessionInput,
} from "./attribution";
import { logActivity } from "./activities";
import { computeLeadScore } from "./scoring";
import { recordEvent } from "./tracking";

export interface CreateLeadFormInput {
  phone: string;
  firstName?: string | null;
  lastName?: string | null;
  email?: string | null;
  familyGroup?: FamilyMember[] | null;
  incomeType?: IncomeType | null;
  grossSalary?: string | number | null;
  currentCoverage?: string | null;
  zone?: string | null;
  /** Slug or id of the prepaga the client asked about. */
  interestedProvider?: string | null;
  timeline?: Timeline | null;
  urgencyNotes?: string | null;
  situation?: string | null;
  observations?: string | null;
  source?: string | null;
  whatsappResponded?: boolean;
  docsAvailable?: boolean;
  session?: TrackingSessionInput | null;
  utmCampaign?: string | null;
  consentAt?: Date | null;
  consentVersion?: string | null;
  /** Seller to assign on creation (e.g. lead source default). Must belong to the org. */
  assignedToId?: string | null;
}

export interface CreateLeadFromFormResult {
  leadId: string;
  contactId: string;
  /** True when a new contact row was created (vs deduped by phone). */
  created: boolean;
}

function toNumericString(value: string | number | null | undefined): string | null {
  if (value == null || value === "") return null;
  const n = typeof value === "string" ? Number(value) : value;
  if (Number.isNaN(n)) return null;
  return String(n);
}

/**
 * Creates contact (deduped by org+phone), lead, attribution, and activity
 * from a website quote form. Optionally links campaign via utm_campaign.
 */
export async function createLeadFromForm(
  db: Database,
  orgId: string,
  input: CreateLeadFormInput
): Promise<CreateLeadFromFormResult> {
  const normalizedPhone = normalizePhone(input.phone);

  if (!normalizedPhone) {
    throw new Error("Teléfono inválido");
  }

  const email = normalizeEmail(input.email);
  const familyGroup = normalizeFamilyGroup(input.familyGroup ?? []);

  const created = await db.transaction(async (tx) => {
    let contactCreated = false;
    let contact = await tx.query.contacts.findFirst({
      where: and(
        eq(contacts.organizationId, orgId),
        eq(contacts.phone, normalizedPhone)
      ),
    });

    if (!contact) {
      const [inserted] = await tx
        .insert(contacts)
        .values({
          organizationId: orgId,
          phone: normalizedPhone,
          firstName: input.firstName?.trim() || null,
          lastName: input.lastName?.trim() || null,
          email,
          isProvisional: !input.firstName?.trim(),
        })
        .returning();
      contact = inserted;
      contactCreated = true;
    } else if (input.firstName || input.lastName || email) {
      const [updated] = await tx
        .update(contacts)
        .set({
          firstName: contact.firstName ?? input.firstName?.trim() ?? null,
          lastName: contact.lastName ?? input.lastName?.trim() ?? null,
          email: contact.email ?? email,
          updatedAt: new Date(),
        })
        .where(eq(contacts.id, contact.id))
        .returning();
      contact = updated;
    }

    let interestedProviderId: string | null = null;
    const providerKey = input.interestedProvider?.trim();
    if (providerKey) {
      const providers = await tx
        .select({ id: healthProviders.id, slug: healthProviders.slug })
        .from(healthProviders)
        .where(eq(healthProviders.organizationId, orgId));
      interestedProviderId =
        providers.find((p) => p.id === providerKey || p.slug === providerKey)?.id ?? null;
    }

    const scoreResult = computeLeadScore({
      timeline: input.timeline,
      familyMembersWithAge: familyGroup.filter((m) => m.age != null).length,
      incomeType: input.incomeType,
      zone: input.zone,
      hasInterestedProvider: Boolean(interestedProviderId),
      hasEmail: Boolean(email ?? contact.email),
      whatsappResponded: input.whatsappResponded,
      docsAvailable: input.docsAvailable,
    });

    const utmCampaign =
      input.utmCampaign?.trim() ||
      input.session?.utmCampaign?.trim() ||
      null;

    let campaignId: string | null = null;
    if (utmCampaign) {
      const campaign = await tx.query.campaigns.findFirst({
        where: and(
          eq(campaigns.organizationId, orgId),
          eq(campaigns.utmCampaign, utmCampaign)
        ),
      });
      campaignId = campaign?.id ?? null;
    }

    const [lead] = await tx
      .insert(leads)
      .values({
        organizationId: orgId,
        contactId: contact.id,
        campaignId,
        assignedToId: input.assignedToId ?? null,
        stage: "NEW",
        commercialClassification: "LEAD",
        score: scoreResult.score,
        scoreBand: scoreResult.band,
        scoreBreakdown: scoreResult.breakdown,
        timeline: input.timeline ?? null,
        familyGroup,
        incomeType: input.incomeType ?? null,
        grossSalary: toNumericString(input.grossSalary),
        currentCoverage: input.currentCoverage?.trim() || null,
        zone: input.zone?.trim() || null,
        interestedProviderId,
        urgencyNotes: input.urgencyNotes?.trim() || null,
        situation: input.situation?.trim() || null,
        observations: input.observations?.trim() || null,
        source: input.source?.trim() || null,
        consentAt: input.consentAt ?? null,
        consentVersion: input.consentVersion ?? null,
      })
      .returning();

    if (input.session?.visitorId && input.session?.sessionId) {
      const attributionData = buildAttributionFromSession(input.session);

      await tx.insert(attributions).values({
        organizationId: orgId,
        leadId: lead.id,
        firstSource: attributionData.firstSource ?? null,
        firstMedium: attributionData.firstMedium ?? null,
        firstCampaign: attributionData.firstCampaign ?? null,
        firstContent: attributionData.firstContent ?? null,
        firstTerm: attributionData.firstTerm ?? null,
        firstLandingUrl: attributionData.firstLandingUrl ?? null,
        firstReferrer: attributionData.firstReferrer ?? null,
        firstGclid: attributionData.firstGclid ?? null,
        firstFbclid: attributionData.firstFbclid ?? null,
        firstTouchAt: attributionData.firstTouchAt ?? null,
        lastSource: attributionData.lastSource ?? null,
        lastMedium: attributionData.lastMedium ?? null,
        lastCampaign: attributionData.lastCampaign ?? null,
        lastContent: attributionData.lastContent ?? null,
        lastTerm: attributionData.lastTerm ?? null,
        lastLandingUrl: attributionData.lastLandingUrl ?? null,
        lastReferrer: attributionData.lastReferrer ?? null,
        lastGclid: attributionData.lastGclid ?? null,
        lastFbclid: attributionData.lastFbclid ?? null,
        lastTouchAt: attributionData.lastTouchAt ?? null,
        convertedAt: attributionData.convertedAt ?? new Date(),
        visitorId: attributionData.visitorId ?? null,
        sessionId: attributionData.sessionId ?? null,
      });

      await recordEvent(tx, {
        organizationId: orgId,
        sessionId: input.session.sessionId,
        visitorId: input.session.visitorId,
        eventType: "lead_created",
        leadId: lead.id,
        payload: { score: scoreResult.score, band: scoreResult.band },
      });
    }

    await logActivity(tx, {
      organizationId: orgId,
      leadId: lead.id,
      contactId: contact.id,
      type: "lead_created",
      description: "Lead creado desde formulario de cotización",
      metadata: {
        score: scoreResult.score,
        band: scoreResult.band,
        campaignId,
        contactCreated,
      },
    });

    logger.info("lead.created", {
      orgId,
      leadId: lead.id,
      contactId: contact.id,
      contactCreated,
    });

    return {
      leadId: lead.id,
      contactId: contact.id,
      created: contactCreated,
    };
  });
  const { runAutomations } = await import("./automation");
  await runAutomations(db, orgId, { type: "LEAD_CREATED", leadId: created.leadId, source: input.source?.trim() || null });
  return created;
}
