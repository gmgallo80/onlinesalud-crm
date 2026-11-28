import { and, eq } from "drizzle-orm";

import type { Database } from "@/db";
import { organizations, settings } from "@/db/schema";
import { env } from "@/lib/env";
import { logger } from "@/lib/logger";

export type WhatsAppOrgResolution =
  | { ok: true; organizationId: string; source: "env" | "settings" | "default_mock" }
  | { ok: false; reason: "UNKNOWN_PHONE_NUMBER" | "NO_ORG" };

type WhatsAppSettingsValue = {
  phoneNumberId?: string;
  businessAccountId?: string;
  mode?: string;
  templates?: unknown[];
};

/**
 * Resolve organization for an inbound WhatsApp webhook.
 *
 * Priority:
 * 1. phone_number_id matches WHATSAPP_PHONE_NUMBER_ID → org by NEXT_PUBLIC_ORG_SLUG
 * 2. settings key `whatsapp` with matching phoneNumberId (multi-org ready)
 * 3. mock + missing phone_number_id → default org (dev simulate)
 * 4. otherwise reject — never assign to a random org
 */
export async function resolveOrganizationForWhatsApp(
  db: Database,
  phoneNumberId: string | null | undefined
): Promise<WhatsAppOrgResolution> {
  const configuredId = env.WHATSAPP_PHONE_NUMBER_ID?.trim() || "";
  const incoming = phoneNumberId?.trim() || "";

  if (incoming && configuredId && incoming === configuredId) {
    const org = await findOrgBySlug(db, env.NEXT_PUBLIC_ORG_SLUG);
    if (!org) return { ok: false, reason: "NO_ORG" };
    return { ok: true, organizationId: org.id, source: "env" };
  }

  if (incoming) {
    const rows = await db
      .select({
        organizationId: settings.organizationId,
        value: settings.value,
      })
      .from(settings)
      .where(eq(settings.key, "whatsapp"));

    for (const row of rows) {
      const value = (row.value ?? {}) as WhatsAppSettingsValue;
      if (value.phoneNumberId && value.phoneNumberId === incoming) {
        return {
          ok: true,
          organizationId: row.organizationId,
          source: "settings",
        };
      }
    }

    logger.warn("whatsapp.org.unresolved", {
      phoneNumberId: incoming,
      reason: "UNKNOWN_PHONE_NUMBER",
    });
    return { ok: false, reason: "UNKNOWN_PHONE_NUMBER" };
  }

  // No phone_number_id in payload (tests / sparse mock) — only allow default org in mock.
  if (env.WHATSAPP_MODE !== "live") {
    const org = await findOrgBySlug(db, env.NEXT_PUBLIC_ORG_SLUG);
    if (!org) return { ok: false, reason: "NO_ORG" };
    return { ok: true, organizationId: org.id, source: "default_mock" };
  }

  return { ok: false, reason: "UNKNOWN_PHONE_NUMBER" };
}

async function findOrgBySlug(db: Database, slug: string) {
  const [org] = await db
    .select({ id: organizations.id })
    .from(organizations)
    .where(eq(organizations.slug, slug))
    .limit(1);
  return org ?? null;
}

/** Upsert org settings.whatsapp.phoneNumberId for multi-org mapping (no migration). */
export async function ensureWhatsAppOrgPhoneMapping(
  db: Database,
  organizationId: string,
  phoneNumberId: string
): Promise<void> {
  const existing = await db
    .select()
    .from(settings)
    .where(
      and(
        eq(settings.organizationId, organizationId),
        eq(settings.key, "whatsapp")
      )
    )
    .limit(1)
    .then((rows) => rows[0] ?? null);

  const prev = (existing?.value ?? {}) as WhatsAppSettingsValue;
  const next: WhatsAppSettingsValue = {
    ...prev,
    phoneNumberId,
    businessAccountId:
      prev.businessAccountId ?? env.WHATSAPP_BUSINESS_ACCOUNT_ID,
  };

  if (existing) {
    await db
      .update(settings)
      .set({ value: next, updatedAt: new Date() })
      .where(
        and(
          eq(settings.organizationId, organizationId),
          eq(settings.key, "whatsapp")
        )
      );
  } else {
    await db.insert(settings).values({
      organizationId,
      key: "whatsapp",
      value: next,
    });
  }
}
