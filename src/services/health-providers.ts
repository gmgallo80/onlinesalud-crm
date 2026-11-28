import { and, asc, eq } from "drizzle-orm";

import type { DbClient } from "@/db";
import { healthPlans, healthProviders } from "@/db/schema";
import { DEFAULT_HEALTH_PROVIDERS } from "@/features/providers/default-catalog";
import { slugifyTemplateKey } from "./email";

export type ProviderWithPlans = {
  id: string;
  name: string;
  slug: string;
  website: string | null;
  notes: string | null;
  isActive: boolean;
  sortOrder: number;
  plans: { id: string; name: string; code: string | null; isActive: boolean; sortOrder: number }[];
};

/** Seeds the default catalog only for an organization that has no provider yet. */
export async function ensureDefaultProviders(db: DbClient, orgId: string): Promise<void> {
  const [any] = await db
    .select({ id: healthProviders.id })
    .from(healthProviders)
    .where(eq(healthProviders.organizationId, orgId))
    .limit(1);
  if (any) return;
  await db.transaction(async (tx) => {
    for (const [i, p] of DEFAULT_HEALTH_PROVIDERS.entries()) {
      const [provider] = await tx
        .insert(healthProviders)
        .values({ organizationId: orgId, name: p.name, slug: p.slug, sortOrder: i })
        .onConflictDoNothing()
        .returning({ id: healthProviders.id });
      if (!provider) continue;
      if (p.plans.length) {
        await tx
          .insert(healthPlans)
          .values(p.plans.map((name, j) => ({ organizationId: orgId, providerId: provider.id, name, sortOrder: j })))
          .onConflictDoNothing();
      }
    }
  });
}

export async function listProvidersWithPlans(
  db: DbClient,
  orgId: string,
  opts: { activeOnly?: boolean } = {}
): Promise<ProviderWithPlans[]> {
  await ensureDefaultProviders(db, orgId);
  const providers = await db
    .select()
    .from(healthProviders)
    .where(eq(healthProviders.organizationId, orgId))
    .orderBy(asc(healthProviders.sortOrder), asc(healthProviders.name));
  const plans = await db
    .select()
    .from(healthPlans)
    .where(eq(healthPlans.organizationId, orgId))
    .orderBy(asc(healthPlans.sortOrder), asc(healthPlans.name));
  return providers
    .filter((p) => !opts.activeOnly || p.isActive)
    .map((p) => ({
      id: p.id,
      name: p.name,
      slug: p.slug,
      website: p.website,
      notes: p.notes,
      isActive: p.isActive,
      sortOrder: p.sortOrder,
      plans: plans
        .filter((pl) => pl.providerId === p.id && (!opts.activeOnly || pl.isActive))
        .map((pl) => ({ id: pl.id, name: pl.name, code: pl.code, isActive: pl.isActive, sortOrder: pl.sortOrder })),
    }));
}

export async function saveProvider(
  db: DbClient,
  input: { orgId: string; id?: string | null; name: string; website?: string | null; notes?: string | null; isActive: boolean; sortOrder?: number }
) {
  const name = input.name.trim().slice(0, 80);
  if (!name) throw new Error("El nombre de la prepaga es obligatorio.");
  const values = {
    name,
    website: input.website?.trim() || null,
    notes: input.notes?.trim()?.slice(0, 2000) || null,
    isActive: input.isActive,
    sortOrder: input.sortOrder ?? 0,
    updatedAt: new Date(),
  };
  if (input.id) {
    const [row] = await db
      .update(healthProviders)
      .set(values)
      .where(and(eq(healthProviders.id, input.id), eq(healthProviders.organizationId, input.orgId)))
      .returning();
    if (!row) throw new Error("Prepaga no encontrada.");
    return row;
  }
  const base = slugifyTemplateKey(name);
  const taken = new Set(
    (await db.select({ slug: healthProviders.slug }).from(healthProviders).where(eq(healthProviders.organizationId, input.orgId))).map((p) => p.slug)
  );
  let slug = base;
  for (let i = 2; taken.has(slug); i++) slug = `${base}-${i}`;
  const [row] = await db
    .insert(healthProviders)
    .values({ organizationId: input.orgId, slug, ...values })
    .returning();
  return row;
}

export async function savePlan(
  db: DbClient,
  input: { orgId: string; providerId: string; id?: string | null; name: string; code?: string | null; isActive: boolean; sortOrder?: number }
) {
  const name = input.name.trim().slice(0, 80);
  if (!name) throw new Error("El nombre del plan es obligatorio.");
  const [provider] = await db
    .select({ id: healthProviders.id })
    .from(healthProviders)
    .where(and(eq(healthProviders.id, input.providerId), eq(healthProviders.organizationId, input.orgId)))
    .limit(1);
  if (!provider) throw new Error("Prepaga no encontrada.");
  const values = {
    name,
    code: input.code?.trim() || null,
    isActive: input.isActive,
    sortOrder: input.sortOrder ?? 0,
    updatedAt: new Date(),
  };
  if (input.id) {
    const [row] = await db
      .update(healthPlans)
      .set(values)
      .where(and(eq(healthPlans.id, input.id), eq(healthPlans.organizationId, input.orgId), eq(healthPlans.providerId, provider.id)))
      .returning();
    if (!row) throw new Error("Plan no encontrado.");
    return row;
  }
  const [row] = await db
    .insert(healthPlans)
    .values({ organizationId: input.orgId, providerId: provider.id, ...values })
    .returning();
  return row;
}

/** Verifies a provider/plan pair belongs to the org (anti-IDOR). Plan must belong to provider. */
export async function assertProviderPlan(
  db: DbClient,
  orgId: string,
  providerId: string | null,
  planId: string | null
): Promise<void> {
  if (providerId) {
    const [p] = await db
      .select({ id: healthProviders.id })
      .from(healthProviders)
      .where(and(eq(healthProviders.id, providerId), eq(healthProviders.organizationId, orgId)))
      .limit(1);
    if (!p) throw new Error("Prepaga no válida.");
  }
  if (planId) {
    if (!providerId) throw new Error("Elegí la prepaga del plan.");
    const [pl] = await db
      .select({ id: healthPlans.id })
      .from(healthPlans)
      .where(and(eq(healthPlans.id, planId), eq(healthPlans.organizationId, orgId), eq(healthPlans.providerId, providerId)))
      .limit(1);
    if (!pl) throw new Error("El plan no corresponde a la prepaga.");
  }
}
