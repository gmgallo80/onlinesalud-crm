import { and, desc, eq, ilike, or, sql } from "drizzle-orm";

import { db, isDbConfigured } from "@/db";
import { contacts, leads } from "@/db/schema";
import { requireAuthOrThrow } from "@/lib/auth/require-auth";
import { resolveDbUserId } from "@/lib/auth/resolve-user";
import { getDefaultOrganizationId } from "@/lib/org";
import { rateLimit } from "@/lib/rate-limit";
import { contactViewer, listContacts } from "@/services/contact-workspace";
import { leadOwnershipCondition } from "@/services/ownership";
import { getStageLabels } from "@/services/stage-labels";

export async function GET(request: Request) {
  if (!isDbConfigured()) return Response.json({ contacts: [], leads: [] });
  let session;
  try {
    session = await requireAuthOrThrow();
  } catch {
    return new Response("No autorizado", { status: 401 });
  }
  const q = (new URL(request.url).searchParams.get("q") ?? "").trim().slice(0, 80);
  if (q.length < 2) return Response.json({ contacts: [], leads: [] });
  if (!rateLimit(`search:${session.id}`, 60, 60_000).ok) return new Response("Demasiadas búsquedas", { status: 429 });
  const orgId = await getDefaultOrganizationId();
  const dbUserId = await resolveDbUserId(session);
  const like = `%${q.replace(/[\\%_]/g, "\\$&")}%`;
  const viewer = await contactViewer(session).catch(() => null);
  const [contactRows, leadRows, labels] = await Promise.all([
    viewer ? listContacts(viewer, q, 1).then((r) => r.rows.slice(0, 6)) : Promise.resolve([]),
    db.select({ id: leads.id, stage: leads.stage, archivedAt: leads.archivedAt, firstName: contacts.firstName, lastName: contacts.lastName, phone: contacts.phone })
      .from(leads).innerJoin(contacts, eq(contacts.id, leads.contactId))
      .where(and(eq(leads.organizationId, orgId), leadOwnershipCondition(session.role, dbUserId),
        or(ilike(sql`concat_ws(' ', ${contacts.firstName}, ${contacts.lastName})`, like), ilike(contacts.phone, like), ilike(sql`coalesce(${leads.holderDni}, '')`, like))))
      .orderBy(desc(leads.createdAt)).limit(8),
    getStageLabels(db, orgId),
  ]);
  return Response.json({
    contacts: contactRows.map((c) => ({ id: c.id, name: [c.firstName, c.lastName].filter(Boolean).join(" ") || c.phone, phone: c.phone })),
    leads: leadRows.map((l) => ({ id: l.id, name: [l.firstName, l.lastName].filter(Boolean).join(" ") || l.phone, stage: l.archivedAt ? "Cementerio" : labels[l.stage] })),
  });
}
