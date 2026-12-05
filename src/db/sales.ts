import { date, index, integer, numeric, pgTable, primaryKey, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";

import { healthPlans, healthProviders, leads, organizations, users } from "./schema";

/**
 * One closed sale (alta) per opportunity. Created when the opportunity reaches WON;
 * holds the contract, the fees and the seller's commission and its liquidation.
 */
export const sales = pgTable(
  "sales",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id").notNull().references(() => organizations.id, { onDelete: "cascade" }),
    leadId: uuid("lead_id").notNull().references(() => leads.id, { onDelete: "cascade" }),
    sellerId: uuid("seller_id").references(() => users.id, { onDelete: "set null" }),
    providerId: uuid("provider_id").references(() => healthProviders.id, { onDelete: "set null" }),
    planId: uuid("plan_id").references(() => healthPlans.id, { onDelete: "set null" }),
    /** SALE_STATUSES */
    status: text("status").notNull().default("NEW"),
    closedAt: date("closed_at").notNull(),
    /** Vigencia desde (primer día del mes de cobertura). */
    effectiveFrom: date("effective_from"),
    affiliateNumber: text("affiliate_number"),
    capitas: integer("capitas").notNull().default(1),
    baseFee: numeric("base_fee", { precision: 14, scale: 2 }),
    discountPct: numeric("discount_pct", { precision: 5, scale: 2 }),
    discountedFee: numeric("discounted_fee", { precision: 14, scale: 2 }),
    finalFee: numeric("final_fee", { precision: 14, scale: 2 }),
    /** YES | UNKNOWN | NOT_YET */
    firstInstallmentPaid: text("first_installment_paid").notNull().default("UNKNOWN"),
    commissionableAmount: numeric("commissionable_amount", { precision: 14, scale: 2 }),
    commissionPct: numeric("commission_pct", { precision: 5, scale: 2 }),
    commissionAmount: numeric("commission_amount", { precision: 14, scale: 2 }),
    /** PENDING | PAID */
    commissionStatus: text("commission_status").notNull().default("PENDING"),
    commissionPaidAt: date("commission_paid_at"),
    /** Período de cobro "YYYY-MM". */
    commissionPeriod: text("commission_period"),
    /** Liquidación de la prepaga al broker. */
    liquidatedAt: date("liquidated_at"),
    liquidatedAmount: numeric("liquidated_amount", { precision: 14, scale: 2 }),
    comment: text("comment"),
    createdById: uuid("created_by_id").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("sales_lead_uidx").on(t.leadId),
    index("sales_org_closed_idx").on(t.organizationId, t.closedAt),
    index("sales_org_seller_idx").on(t.organizationId, t.sellerId),
  ]
);

/** Connection activity per user and day (Reportes → Actividad). */
export const userActivityDays = pgTable(
  "user_activity_days",
  {
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    organizationId: uuid("organization_id").notNull().references(() => organizations.id, { onDelete: "cascade" }),
    /** Local day (America/Argentina/Buenos_Aires), YYYY-MM-DD. */
    day: date("day").notNull(),
    firstSeenAt: timestamp("first_seen_at", { withTimezone: true }).notNull(),
    lastSeenAt: timestamp("last_seen_at", { withTimezone: true }).notNull(),
    activeSeconds: integer("active_seconds").notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.userId, t.day] }), index("user_activity_days_org_day_idx").on(t.organizationId, t.day)]
);
