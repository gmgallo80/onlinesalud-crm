import { eq } from "drizzle-orm";

import { db, isDbConfigured } from "@/db";
import { organizations } from "@/db/schema";
import { env } from "@/lib/env";

/** Fallback UUID when DATABASE_URL is not configured. */
export const DEMO_ORG_ID = "00000000-0000-4000-8000-000000000001";

export async function getDefaultOrganizationId(): Promise<string> {
  if (!isDbConfigured()) {
    return DEMO_ORG_ID;
  }

  try {
    const org = await db.query.organizations.findFirst({
      where: eq(organizations.slug, env.NEXT_PUBLIC_ORG_SLUG),
      columns: { id: true },
    });
    return org?.id ?? DEMO_ORG_ID;
  } catch {
    return DEMO_ORG_ID;
  }
}

export async function getDefaultOrganization() {
  if (!isDbConfigured()) return null;

  try {
    return db.query.organizations.findFirst({
      where: eq(organizations.slug, env.NEXT_PUBLIC_ORG_SLUG),
    });
  } catch {
    return null;
  }
}
