import { and, asc, desc, eq, ilike, inArray, ne, or, sql, type SQL } from "drizzle-orm";

import type { DbClient } from "@/db";
import { sales } from "@/db/sales";
import { contacts, healthPlans, healthProviders, leads, settings, users } from "@/db/schema";
import { commissionAmount, discountedFee, resolveCommissionPct } from "@/features/sales/calc";
import type { CommissionStatus, FirstInstallmentPaid, SaleStatus } from "@/features/sales/constants";
import { formatDateKey } from "@/lib/datetime";
import { logActivity } from "./activities";

export const COMMISSION_SETTINGS_KEY = "commission_settings";

export type CommissionSettings = { defaultPct: string | null };

export async function getCommissionSettings(db: DbClient, orgId: string): Promise<CommissionSettings> {
  const [row] = await db.select({ value: settings.value }).from(settings)
    .where(and(eq(settings.organizationId, orgId), eq(settings.key, COMMISSION_SETTINGS_KEY))).limit(1);
  const v = row?.value?.defaultPct;
  return { defaultPct: typeof v === "string" || typeof v === "number" ? String(v) : null };
}

export async function saveCommissionSettings(db: DbClient, orgId: string, value: CommissionSettings) {
  await db.insert(settings).values({ organizationId: orgId, key: COMMISSION_SETTINGS_KEY, value })
    .onConflictDoUpdate({ target: [settings.organizationId, settings.key], set: { value, updatedAt: new Date() } });
}

/** Members of the family group (cápitas), at least 1. */
export function capitasOf(familyGroup: unknown): number {
  return Array.isArray(familyGroup) && familyGroup.length > 0 ? familyGroup.length : 1;
}

/**
 * Creates the sale when an opportunity reaches WON (or reactivates a cancelled one).
 * Seller, prepaga, plan, cápitas and fee come from the opportunity; commission % from the seller or the org default.
 */
export async function ensureSaleForLead(tx: DbClient, input: { orgId: string; leadId: string; actorUserId: string | null; closedAt?: string | null }) {
  const [existing] = await tx.select({ id: sales.id, status: sales.status }).from(sales)
    .where(and(eq(sales.leadId, input.leadId), eq(sales.organizationId, input.orgId))).limit(1);
  if (existing) {
    if (existing.status === "CANCELLED") {
      await tx.update(sales).set({ status: "NEW", updatedAt: new Date() }).where(eq(sales.id, existing.id));
    }
    return existing.id;
  }
  const [lead] = await tx.select({
    assignedToId: leads.assignedToId, quotedProviderId: leads.quotedProviderId, quotedPlanId: leads.quotedPlanId,
    quotedAmount: leads.quotedAmount, familyGroup: leads.familyGroup, enrollmentDate: leads.enrollmentDate,
  }).from(leads).where(and(eq(leads.id, input.leadId), eq(leads.organizationId, input.orgId))).limit(1);
  if (!lead) return null;
  const [seller] = lead.assignedToId
    ? await tx.select({ commissionPct: users.commissionPct }).from(users)
        .where(and(eq(users.id, lead.assignedToId), eq(users.organizationId, input.orgId))).limit(1)
    : [];
  const { defaultPct } = await getCommissionSettings(tx, input.orgId);
  const pct = resolveCommissionPct(seller?.commissionPct ?? null, defaultPct);
  const [row] = await tx.insert(sales).values({
    organizationId: input.orgId,
    leadId: input.leadId,
    sellerId: lead.assignedToId,
    providerId: lead.quotedProviderId,
    planId: lead.quotedPlanId,
    closedAt: input.closedAt || formatDateKey(new Date()),
    effectiveFrom: lead.enrollmentDate,
    capitas: capitasOf(lead.familyGroup),
    finalFee: lead.quotedAmount,
    commissionableAmount: lead.quotedAmount,
    commissionPct: pct,
    commissionAmount: commissionAmount(lead.quotedAmount, pct),
    createdById: input.actorUserId,
  }).onConflictDoNothing().returning({ id: sales.id });
  return row?.id ?? null;
}

/** When an opportunity leaves WON the sale is kept for history but marked as cancelled. */
export async function cancelSaleForLead(tx: DbClient, orgId: string, leadId: string) {
  await tx.update(sales).set({ status: "CANCELLED", updatedAt: new Date() })
    .where(and(eq(sales.leadId, leadId), eq(sales.organizationId, orgId), ne(sales.status, "CANCELLED")));
}

// ─── Listing ────────────────────────────────────────────────────────────────

export type SalesViewer = { orgId: string; dbUserId: string | null; seeAll: boolean };

export type SalesFilters = {
  sellerId?: string | null;
  status?: SaleStatus | "ALL" | null;
  providerId?: string | null;
  incomeType?: string | null;
  commissionStatus?: CommissionStatus | null;
  period?: string | null;
  from?: string | null;
  to?: string | null;
  dateField?: "closed" | "created";
  q?: string | null;
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DAY = /^\d{4}-\d{2}-\d{2}$/;

function salesWhere(viewer: SalesViewer, f: SalesFilters): SQL | undefined {
  const parts: (SQL | undefined)[] = [eq(sales.organizationId, viewer.orgId)];
  if (!viewer.seeAll) parts.push(viewer.dbUserId ? eq(sales.sellerId, viewer.dbUserId) : sql`false`);
  if (f.sellerId && UUID.test(f.sellerId)) parts.push(eq(sales.sellerId, f.sellerId));
  if (f.status && f.status !== "ALL") parts.push(eq(sales.status, f.status));
  else if (!f.status) parts.push(ne(sales.status, "CANCELLED"));
  if (f.providerId && UUID.test(f.providerId)) parts.push(eq(sales.providerId, f.providerId));
  if (f.incomeType) parts.push(sql`${leads.incomeType}::text = ${f.incomeType}`);
  if (f.commissionStatus) parts.push(eq(sales.commissionStatus, f.commissionStatus));
  if (f.period === "_none") parts.push(sql`${sales.commissionPeriod} is null`);
  else if (f.period) parts.push(eq(sales.commissionPeriod, f.period));
  const dateCol = f.dateField === "created" ? sql`(${leads.createdAt} at time zone 'America/Argentina/Buenos_Aires')::date` : sql`${sales.closedAt}`;
  if (f.from && DAY.test(f.from)) parts.push(sql`${dateCol} >= ${f.from}`);
  if (f.to && DAY.test(f.to)) parts.push(sql`${dateCol} <= ${f.to}`);
  if (f.q) {
    const q = `%${f.q.trim().slice(0, 80).replace(/[\\%_]/g, "\\$&")}%`;
    parts.push(or(ilike(sql`concat_ws(' ', ${contacts.firstName}, ${contacts.lastName})`, q), ilike(contacts.phone, q), ilike(sql`coalesce(${leads.holderDni}, '')`, q)));
  }
  return and(...parts);
}

export async function listSales(db: DbClient, viewer: SalesViewer, f: SalesFilters) {
  return db.select({
    id: sales.id, leadId: sales.leadId, status: sales.status, closedAt: sales.closedAt, effectiveFrom: sales.effectiveFrom,
    capitas: sales.capitas, finalFee: sales.finalFee, commissionableAmount: sales.commissionableAmount,
    commissionPct: sales.commissionPct, commissionAmount: sales.commissionAmount, commissionStatus: sales.commissionStatus,
    commissionPeriod: sales.commissionPeriod, firstInstallmentPaid: sales.firstInstallmentPaid, liquidatedAt: sales.liquidatedAt,
    comment: sales.comment, sellerName: users.fullName, sellerId: sales.sellerId, provider: healthProviders.name, plan: healthPlans.name,
    firstName: contacts.firstName, lastName: contacts.lastName, incomeType: leads.incomeType, zone: leads.zone,
  })
    .from(sales)
    .innerJoin(leads, and(eq(leads.id, sales.leadId), eq(leads.organizationId, viewer.orgId)))
    .innerJoin(contacts, eq(contacts.id, leads.contactId))
    .leftJoin(users, eq(users.id, sales.sellerId))
    .leftJoin(healthProviders, eq(healthProviders.id, sales.providerId))
    .leftJoin(healthPlans, eq(healthPlans.id, sales.planId))
    .where(salesWhere(viewer, f))
    .orderBy(desc(sales.closedAt), desc(sales.createdAt))
    .limit(1000);
}

export async function listCommissionPeriods(db: DbClient, orgId: string): Promise<string[]> {
  const rows = await db.selectDistinct({ p: sales.commissionPeriod }).from(sales)
    .where(and(eq(sales.organizationId, orgId), sql`${sales.commissionPeriod} is not null`)).orderBy(desc(sales.commissionPeriod));
  return rows.map((r) => r.p!).filter(Boolean);
}

export async function getSale(db: DbClient, viewer: SalesViewer, id: string) {
  if (!UUID.test(id)) return null;
  const [row] = await db.select({ sale: sales, lead: leads, contact: contacts })
    .from(sales)
    .innerJoin(leads, and(eq(leads.id, sales.leadId), eq(leads.organizationId, viewer.orgId)))
    .innerJoin(contacts, eq(contacts.id, leads.contactId))
    .where(and(eq(sales.id, id), eq(sales.organizationId, viewer.orgId),
      viewer.seeAll ? undefined : viewer.dbUserId ? eq(sales.sellerId, viewer.dbUserId) : sql`false`))
    .limit(1);
  return row ?? null;
}

export async function getSaleByLead(db: DbClient, orgId: string, leadId: string) {
  const [row] = await db.select().from(sales).where(and(eq(sales.leadId, leadId), eq(sales.organizationId, orgId))).limit(1);
  return row ?? null;
}

// ─── Editing ────────────────────────────────────────────────────────────────

export type SaleContractPatch = {
  status: SaleStatus;
  closedAt: string;
  effectiveFrom: string | null;
  affiliateNumber: string | null;
  providerId: string | null;
  planId: string | null;
  capitas: number;
  baseFee: string | null;
  discountPct: string | null;
  finalFee: string | null;
  firstInstallmentPaid: FirstInstallmentPaid;
  comment: string | null;
};

export type SaleMoneyPatch = {
  sellerId: string | null;
  commissionableAmount: string | null;
  commissionPct: string | null;
  commissionStatus: CommissionStatus;
  commissionPaidAt: string | null;
  commissionPeriod: string | null;
  liquidatedAt: string | null;
  liquidatedAmount: string | null;
};

/**
 * Saves a sale. Contract data can be edited by whoever sees the sale; money fields
 * (seller, commission, collection, liquidation) only when `money` is passed (managers).
 */
export async function updateSale(db: DbClient, input: {
  orgId: string; viewer: SalesViewer; id: string; actorUserId: string | null;
  contract: SaleContractPatch; money?: SaleMoneyPatch | null;
}) {
  const found = await getSale(db, input.viewer, input.id);
  if (!found) throw new Error("Venta no encontrada");
  const c = input.contract;
  for (const d of [c.closedAt, c.effectiveFrom]) if (d && !DAY.test(d)) throw new Error("Fecha inválida");
  if (!c.closedAt) throw new Error("La fecha de cierre es obligatoria");
  if (!Number.isInteger(c.capitas) || c.capitas < 1 || c.capitas > 30) throw new Error("Cápitas inválidas");
  if (c.providerId && !UUID.test(c.providerId)) throw new Error("Prepaga no válida");
  if (c.planId && !UUID.test(c.planId)) throw new Error("Plan no válido");
  if (c.providerId) {
    const [p] = await db.select({ id: healthProviders.id }).from(healthProviders)
      .where(and(eq(healthProviders.id, c.providerId), eq(healthProviders.organizationId, input.orgId))).limit(1);
    if (!p) throw new Error("Prepaga no válida");
  }
  if (c.planId) {
    const [pl] = await db.select({ id: healthPlans.id }).from(healthPlans)
      .where(and(eq(healthPlans.id, c.planId), eq(healthPlans.organizationId, input.orgId), c.providerId ? eq(healthPlans.providerId, c.providerId) : sql`false`)).limit(1);
    if (!pl) throw new Error("El plan no corresponde a la prepaga");
  }
  const values: Partial<typeof sales.$inferInsert> = {
    status: c.status,
    closedAt: c.closedAt,
    effectiveFrom: c.effectiveFrom,
    affiliateNumber: c.affiliateNumber,
    providerId: c.providerId,
    planId: c.planId,
    capitas: c.capitas,
    baseFee: c.baseFee,
    discountPct: c.discountPct,
    discountedFee: discountedFee(c.baseFee, c.discountPct),
    finalFee: c.finalFee,
    firstInstallmentPaid: c.firstInstallmentPaid,
    comment: c.comment,
    updatedAt: new Date(),
  };
  const m = input.money;
  if (m) {
    for (const d of [m.commissionPaidAt, m.liquidatedAt]) if (d && !DAY.test(d)) throw new Error("Fecha inválida");
    if (m.sellerId) {
      if (!UUID.test(m.sellerId)) throw new Error("Vendedor no válido");
      const [u] = await db.select({ id: users.id }).from(users)
        .where(and(eq(users.id, m.sellerId), eq(users.organizationId, input.orgId))).limit(1);
      if (!u) throw new Error("Vendedor no válido");
    }
    Object.assign(values, {
      sellerId: m.sellerId,
      commissionableAmount: m.commissionableAmount,
      commissionPct: m.commissionPct,
      commissionAmount: commissionAmount(m.commissionableAmount, m.commissionPct),
      commissionStatus: m.commissionStatus,
      commissionPaidAt: m.commissionStatus === "PAID" ? m.commissionPaidAt || formatDateKey(new Date()) : null,
      commissionPeriod: m.commissionPeriod,
      liquidatedAt: m.liquidatedAt,
      liquidatedAmount: m.liquidatedAmount,
    });
  }
  await db.update(sales).set(values).where(and(eq(sales.id, input.id), eq(sales.organizationId, input.orgId)));
  await logActivity(db, {
    organizationId: input.orgId, leadId: found.sale.leadId, actorUserId: input.actorUserId,
    type: "sale_updated", description: "Venta actualizada",
  });
}

/** Bulk: mark commissions as collected (cobradas) and/or assign a collection period. */
export async function markCommissions(db: DbClient, input: { orgId: string; ids: string[]; status?: CommissionStatus; period?: string | null }) {
  const ids = input.ids.filter((id) => UUID.test(id)).slice(0, 500);
  if (!ids.length) return 0;
  const set: Partial<typeof sales.$inferInsert> = { updatedAt: new Date() };
  if (input.status) {
    set.commissionStatus = input.status;
    set.commissionPaidAt = input.status === "PAID" ? formatDateKey(new Date()) : null;
  }
  if (input.period !== undefined) set.commissionPeriod = input.period;
  const rows = await db.update(sales).set(set).where(and(eq(sales.organizationId, input.orgId), inArray(sales.id, ids))).returning({ id: sales.id });
  return rows.length;
}

export async function listSellers(db: DbClient, orgId: string) {
  return db.select({ id: users.id, fullName: users.fullName, commissionPct: users.commissionPct, role: users.role, isActive: users.isActive })
    .from(users).where(eq(users.organizationId, orgId)).orderBy(asc(users.fullName));
}

export async function setSellerCommissionPct(db: DbClient, orgId: string, userId: string, pct: string | null) {
  if (!UUID.test(userId)) throw new Error("Vendedor no válido");
  const rows = await db.update(users).set({ commissionPct: pct, updatedAt: new Date() })
    .where(and(eq(users.id, userId), eq(users.organizationId, orgId))).returning({ id: users.id });
  if (!rows.length) throw new Error("Vendedor no válido");
}


