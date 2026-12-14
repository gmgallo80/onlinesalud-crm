import { db, isDbConfigured } from "@/db";
import { requireAuthOrThrow } from "@/lib/auth/require-auth";
import { resolveDbUserId } from "@/lib/auth/resolve-user";
import { csvCell } from "@/lib/csv";
import { formatDateTime } from "@/lib/datetime";
import { getDefaultOrganizationId } from "@/lib/org";
import { BOARD_ACTION_FILTERS, loadBoard, parseBoardFilters } from "@/services/pipeline-board";
import { getStageLabels } from "@/services/stage-labels";
import { INCOME_TYPE_LABELS, isIncomeType } from "@/types";

export async function GET(request: Request) {
  if (!isDbConfigured()) return new Response("Base de datos no configurada", { status: 503 });
  let session;
  try {
    session = await requireAuthOrThrow();
  } catch {
    return new Response("No autorizado", { status: 401 });
  }
  const url = new URL(request.url);
  const orgId = await getDefaultOrganizationId();
  const filters = parseBoardFilters(Object.fromEntries(url.searchParams.entries()));
  const [cards, labels] = await Promise.all([
    loadBoard(db, { orgId, role: session.role, dbUserId: await resolveDbUserId(session), filters }),
    getStageLabels(db, orgId),
  ]);
  const head = ["Nombre", "Teléfono", "Etapa", "Creada", "Vendedor", "Fuente", "Situación", "Residencia", "Cápitas", "Grupo", "Prepaga", "Plan", "Valor cotizado", "Respondió", "Interesado", "Nuevo", "Próxima acción"];
  const lines = [head, ...cards.map((c) => [
    [c.firstName, c.lastName].filter(Boolean).join(" "),
    c.phone,
    c.column === "RECONTACTED" ? "Recontactados" : c.column === "NO_RESPONSE" ? "Nunca respondieron" : c.column === "DISCARDED" ? "Descartados" : labels[c.stage],
    formatDateTime(c.createdAt),
    c.assigneeName ?? "",
    c.source ?? "",
    c.incomeType && isIncomeType(c.incomeType) ? INCOME_TYPE_LABELS[c.incomeType] : "",
    c.zone ?? "",
    String(c.capitas),
    c.familySummary ?? "",
    c.provider ?? "",
    c.plan ?? "",
    c.quotedAmount ?? "",
    c.responded ? "Sí" : "No",
    c.interested ? "Sí" : "No",
    c.isNew ? "Sí" : "No",
    c.actionState === "none" ? BOARD_ACTION_FILTERS.none : `${BOARD_ACTION_FILTERS[c.actionState]} ${c.nextActionAt ? formatDateTime(c.nextActionAt) : ""}`,
  ])];
  const body = "﻿" + lines.map((l) => l.map(csvCell).join(",")).join("\r\n") + "\r\n";
  return new Response(body, {
    headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="tablero.csv"`, "Cache-Control": "no-store" },
  });
}
