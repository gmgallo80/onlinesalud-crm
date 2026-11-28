import { and, eq } from "drizzle-orm";

import { db, isDbConfigured } from "@/db";
import { users } from "@/db/schema";
import type { SessionUser } from "@/lib/auth/types";
import { getDefaultOrganizationId } from "@/lib/org";

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/**
 * Resolves the DB user id for the current session.
 * Demo auth uses non-UUID ids — we look up by email after seed.
 */
export async function resolveDbUserId(
  session: SessionUser
): Promise<string | null> {
  if (UUID_RE.test(session.id)) return session.id;
  if (!isDbConfigured()) return null;

  const orgId = await getDefaultOrganizationId();
  const row = await db.query.users.findFirst({
    where: and(
      eq(users.organizationId, orgId),
      eq(users.email, session.email)
    ),
    columns: { id: true },
  });
  return row?.id ?? null;
}
