"use server";

import { revalidatePath } from "next/cache";

import { db, isDbConfigured } from "@/db";
import { canManageCatalog, canViewAllLeads } from "@/lib/auth/policies";
import { requireAuthOrThrow, requireCapabilityOrThrow } from "@/lib/auth/require-auth";
import { resolveDbUserId } from "@/lib/auth/resolve-user";
import { parseMoneyInput } from "@/lib/money";
import { getDefaultOrganizationId } from "@/lib/org";
import { markCommissions, saveCommissionSettings, setSellerCommissionPct, updateSale } from "@/services/sales";

import { parsePercentInput, parsePeriod } from "./calc";
import { isCommissionStatus, isFirstInstallment, isSaleStatus } from "./constants";

type Result = { ok: true } | { ok: false; error: string };

function text(fd: FormData, key: string, max = 200): string | null {
  const v = fd.get(key);
  if (typeof v !== "string") return null;
  const t = v.trim();
  return t ? t.slice(0, max) : null;
}

function money(fd: FormData, key: string, label: string): string | null {
  const raw = text(fd, key, 40);
  if (!raw) return null;
  const v = parseMoneyInput(raw);
  if (v == null) throw new Error(`${label}: valor inválido`);
  return v;
}

function percent(fd: FormData, key: string, label: string): string | null {
  const raw = text(fd, key, 10);
  if (!raw) return null;
  const v = parsePercentInput(raw);
  if (v == null) throw new Error(`${label}: porcentaje inválido (0 a 100)`);
  return v;
}

function fail(err: unknown): Result {
  return { ok: false, error: err instanceof Error ? err.message : "No se pudo guardar" };
}

export async function updateSaleAction(id: string, fd: FormData): Promise<Result> {
  try {
    const session = await requireAuthOrThrow();
    if (!isDbConfigured()) throw new Error("Base de datos no configurada");
    const orgId = await getDefaultOrganizationId();
    const dbUserId = await resolveDbUserId(session);
    const viewer = { orgId, dbUserId, seeAll: canViewAllLeads(session.role) };
    const status = text(fd, "status", 20);
    const first = text(fd, "firstInstallmentPaid", 20);
    const capitas = Number(text(fd, "capitas", 3) ?? "1");
    const contract = {
      status: isSaleStatus(status) ? status : "NEW" as const,
      closedAt: text(fd, "closedAt", 10) ?? "",
      effectiveFrom: text(fd, "effectiveFrom", 10),
      affiliateNumber: text(fd, "affiliateNumber", 40),
      providerId: text(fd, "providerId", 40),
      planId: text(fd, "planId", 40),
      capitas,
      baseFee: money(fd, "baseFee", "Cuota base"),
      discountPct: percent(fd, "discountPct", "Descuento"),
      finalFee: money(fd, "finalFee", "Cuota final"),
      firstInstallmentPaid: isFirstInstallment(first) ? first : "UNKNOWN" as const,
      comment: text(fd, "comment", 2000),
    };
    const canMoney = canManageCatalog(session.role);
    const commissionStatus = text(fd, "commissionStatus", 10);
    const periodRaw = text(fd, "commissionPeriod", 7);
    const period = periodRaw ? parsePeriod(periodRaw) : null;
    if (canMoney && periodRaw && !period) throw new Error("Período de cobro inválido (AAAA-MM)");
    const moneyPatch = canMoney
      ? {
          sellerId: text(fd, "sellerId", 40),
          commissionableAmount: money(fd, "commissionableAmount", "Facturación comisionable"),
          commissionPct: percent(fd, "commissionPct", "% de comisión"),
          commissionStatus: isCommissionStatus(commissionStatus) ? commissionStatus : "PENDING" as const,
          commissionPaidAt: text(fd, "commissionPaidAt", 10),
          commissionPeriod: period,
          liquidatedAt: text(fd, "liquidatedAt", 10),
          liquidatedAmount: money(fd, "liquidatedAmount", "Monto liquidado"),
        }
      : null;
    await updateSale(db, { orgId, viewer, id, actorUserId: dbUserId, contract, money: moneyPatch });
    revalidatePath("/admin/ventas");
    revalidatePath(`/admin/ventas/${id}`);
    return { ok: true };
  } catch (err) {
    return fail(err);
  }
}

export async function markCommissionsAction(input: { ids: string[]; status?: "PENDING" | "PAID"; period?: string | null }): Promise<Result & { count?: number }> {
  try {
    await requireCapabilityOrThrow(canManageCatalog);
    if (!isDbConfigured()) throw new Error("Base de datos no configurada");
    const orgId = await getDefaultOrganizationId();
    const status = input.status && isCommissionStatus(input.status) ? input.status : undefined;
    let period: string | null | undefined = undefined;
    if (input.period !== undefined) {
      period = input.period === null || input.period === "" ? null : parsePeriod(input.period);
      if (input.period && !period) throw new Error("Período inválido (AAAA-MM)");
    }
    const count = await markCommissions(db, { orgId, ids: Array.isArray(input.ids) ? input.ids.map(String) : [], status, period });
    revalidatePath("/admin/ventas");
    return { ok: true, count };
  } catch (err) {
    return fail(err);
  }
}

export async function saveCommissionDefaultAction(fd: FormData): Promise<Result> {
  try {
    await requireCapabilityOrThrow(canManageCatalog);
    const orgId = await getDefaultOrganizationId();
    await saveCommissionSettings(db, orgId, { defaultPct: percent(fd, "defaultPct", "% general") });
    revalidatePath("/admin/settings/comisiones");
    return { ok: true };
  } catch (err) {
    return fail(err);
  }
}

export async function saveSellerCommissionAction(fd: FormData): Promise<Result> {
  try {
    await requireCapabilityOrThrow(canManageCatalog);
    const orgId = await getDefaultOrganizationId();
    await setSellerCommissionPct(db, orgId, text(fd, "userId", 40) ?? "", percent(fd, "pct", "% del vendedor"));
    revalidatePath("/admin/settings/comisiones");
    return { ok: true };
  } catch (err) {
    return fail(err);
  }
}
