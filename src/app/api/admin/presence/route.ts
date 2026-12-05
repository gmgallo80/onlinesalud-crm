import { db, isDbConfigured } from "@/db";
import { requireAuthOrThrow } from "@/lib/auth/require-auth";
import { resolveDbUserId } from "@/lib/auth/resolve-user";
import { getDefaultOrganizationId } from "@/lib/org";
import { rateLimit } from "@/lib/rate-limit";
import { recordPresence } from "@/services/ops-reports";

/** Heartbeat from an open CRM tab (Reportes → Actividad de conexión). */
export async function POST() {
  if (!isDbConfigured()) return new Response(null, { status: 204 });
  let session;
  try {
    session = await requireAuthOrThrow();
  } catch {
    return new Response(null, { status: 401 });
  }
  if (!rateLimit(`presence:${session.id}`, 3, 60_000).ok) return new Response(null, { status: 204 });
  const userId = await resolveDbUserId(session);
  if (userId) await recordPresence(db, { orgId: await getDefaultOrganizationId(), userId }).catch(() => undefined);
  return new Response(null, { status: 204 });
}
