import Link from "next/link";
import { notFound } from "next/navigation";
import { and, desc, eq } from "drizzle-orm";

import { PageHeader } from "@/components/admin/page-header";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { db, isDbConfigured } from "@/db";
import {
  activities,
  attributions,
  contacts,
  conversations,
  leadHealthNotes,
  leads,
  notes,
  tasks,
  users,
} from "@/db/schema";
import {
  AssignLeadSelect,
  AssigneeBadge,
} from "@/features/leads/assign-lead-select";
import { AddNoteForm, LeadTasksSection } from "@/features/leads/lead-detail-forms";
import { LeadClassificationActions } from "@/features/leads/lead-classification-actions";
import { LeadWhatsAppContactButton } from "@/features/leads/lead-whatsapp-contact-button";
import {
  HealthNotesForm,
  HealthPlanDataForm,
  LeadEmailComposer,
  LeadWhatsAppTemplates,
  QuoteForm,
} from "@/features/leads/health-plan-forms";
import { StageChangeControl } from "@/features/leads/stage-change-control";
import { AdminCommentForm, HolderDataForm, LeadFlagsControl } from "@/features/leads/holder-forms";
import { SALE_STATUS_LABELS, isSaleStatus } from "@/features/sales/constants";
import { getSaleByLead } from "@/services/sales";
import { formatDuration } from "@/services/ops-reports";
import { ArchiveButton, ReactivateButton } from "@/features/cementerio/lead-archive-buttons";
import { summarizeFamilyGroup } from "@/features/leads/family-group";
import { EMAIL_TEMPLATE_VARIABLES } from "@/features/email/render";
import { resolveEmailStatus } from "@/integrations/email";
import { listTemplates } from "@/integrations/whatsapp/templates";
import {
  canAssignLead,
  canAssignTaskToOthers,
  canViewHealthData,
  canViewLead,
} from "@/lib/auth/policies";
import { requireAuth } from "@/lib/auth/require-auth";
import { resolveDbUserId } from "@/lib/auth/resolve-user";
import { getDefaultOrganizationId } from "@/lib/org";
import { formatDate, formatDateTime } from "@/lib/datetime";
import { formatMoneyArs } from "@/lib/money";
import { displayName, displayPhone } from "@/lib/utils";
import { contactViewer } from "@/services/contact-workspace";
import { listEmailTemplates, listLeadEmails } from "@/services/email";
import { listProvidersWithPlans } from "@/services/health-providers";
import { listAssignableUsers } from "@/services/ownership";
import { getStageLabels } from "@/services/stage-labels";
import { LinkedAppointments } from "@/features/agenda/linked-appointments";
import { listLinkedAppointments } from "@/services/agenda-queries";
import { isTaskOverdue, type TaskListItem } from "@/services/tasks";
import { isWithinWhatsAppSession } from "@/services/whatsapp-inbound";
import type { TaskPriority, TaskSource, TaskStatus, TaskType } from "@/types";
import {
  INCOME_TYPE_LABELS,
  LOST_REASON_LABELS,
  SCORE_BAND_LABELS,
} from "@/types";

const SOURCE_LABELS: Record<string, string> = {
  landing_form: "Formulario web",
  quote_form: "Formulario de cotización",
  manual: "Carga manual",
  whatsapp: "WhatsApp",
};

const EMAIL_STATUS_LABELS: Record<string, string> = {
  SENT: "Enviado",
  MOCK: "Modo prueba",
  FAILED: "Falló",
};

interface LeadDetailPageProps {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ wa?: string }>;
}

export default async function LeadDetailPage({
  params,
  searchParams,
}: LeadDetailPageProps) {
  const session = await requireAuth();
  const { id } = await params;
  const { wa: waQuery } = await searchParams;
  const orgId = await getDefaultOrganizationId();
  const dbUserId = await resolveDbUserId(session);
  const canAssign = canAssignLead(session.role);

  if (!isDbConfigured()) {
    return (
      <div className="space-y-6">
        <PageHeader title="Ficha de lead" />
        <Card>
          <CardContent className="py-12 text-center text-sm text-muted-foreground">
            Base de datos no configurada. Configure DATABASE_URL para ver fichas
            de leads.
          </CardContent>
        </Card>
      </div>
    );
  }

  let leadRow: Awaited<ReturnType<typeof fetchLead>> = null;

  try {
    leadRow = await fetchLead(orgId, id);
  } catch {
    leadRow = null;
  }

  if (!leadRow || !canViewLead(session, leadRow.lead, dbUserId)) {
    notFound();
  }

  const { lead, contact, attribution, activityRows, noteRows, taskItems, assignee } =
    leadRow;

  // NUEVO: the card stays flagged until its seller opens it for the first time.
  if (!lead.firstOpenedAt && dbUserId && lead.assignedToId === dbUserId) {
    await db.update(leads).set({ firstOpenedAt: new Date() }).where(and(eq(leads.id, lead.id), eq(leads.organizationId, orgId))).catch(() => undefined);
  }
  const sale = await getSaleByLead(db, orgId, lead.id).catch(() => null);

  const [waConversation] = await db
    .select({
      lastCustomerMessageAt: conversations.lastCustomerMessageAt,
    })
    .from(conversations)
    .where(
      and(
        eq(conversations.organizationId, orgId),
        eq(conversations.contactId, contact.id)
      )
    )
    .orderBy(desc(conversations.updatedAt))
    .limit(1);

  const withinWhatsAppSession = isWithinWhatsAppSession(
    waConversation?.lastCustomerMessageAt ?? null
  );
  const isNoLead = lead.commercialClassification === "NO_LEAD";

  const canChooseTaskAssignee = canAssignTaskToOthers(session.role);
  const taskAssignees = canChooseTaskAssignee
    ? await listAssignableUsers(db, orgId)
    : dbUserId
      ? [{ id: dbUserId, fullName: session.fullName }]
      : [];

  const assignable = canAssign ? await listAssignableUsers(db, orgId) : [];
  const leadLabel = displayName(contact.firstName, contact.lastName);
  const viewer = await contactViewer(session).catch(() => null);
  const agenda = viewer ? await listLinkedAppointments(viewer, { leadId: lead.id }) : { upcoming: [], past: [] };

  const [stageLabels, providers, emailTemplates, sentEmails] = await Promise.all([
    getStageLabels(db, orgId),
    listProvidersWithPlans(db, orgId, { activeOnly: true }),
    listEmailTemplates(db, orgId, { activeOnly: true }),
    listLeadEmails(db, orgId, lead.id),
  ]);
  const providerOptions = providers.map((p) => ({
    id: p.id,
    name: p.name,
    plans: p.plans.map((pl) => ({ id: pl.id, name: pl.name })),
  }));
  const providerName = (id: string | null) => providers.find((p) => p.id === id)?.name ?? null;
  const quotedPlanName =
    providers.find((p) => p.id === lead.quotedProviderId)?.plans.find((pl) => pl.id === lead.quotedPlanId)?.name ?? null;

  const showHealth = canViewHealthData(session, lead, dbUserId);
  const [healthNote] = showHealth
    ? await db
        .select({ body: leadHealthNotes.body, hasPreexisting: leadHealthNotes.hasPreexisting, weightKg: leadHealthNotes.weightKg, heightCm: leadHealthNotes.heightCm, lastMenstruationDate: leadHealthNotes.lastMenstruationDate, updatedAt: leadHealthNotes.updatedAt })
        .from(leadHealthNotes)
        .where(and(eq(leadHealthNotes.organizationId, orgId), eq(leadHealthNotes.leadId, lead.id)))
        .limit(1)
    : [];

  const emailMock = resolveEmailStatus().status !== "SMTP";
  const waTemplates = listTemplates().map((t) => ({ key: t.key, label: t.label, approved: t.approved }));
  const familySummary = summarizeFamilyGroup(lead.familyGroup ?? []);

  const pendingTasks = taskItems.filter(
    (t) => t.status === "PENDING" || t.status === "IN_PROGRESS"
  );
  const completedTasks = taskItems.filter((t) => t.status === "COMPLETED");
  const waError =
    waQuery === "invalid_phone"
      ? "No se pudo abrir WhatsApp: el teléfono del contacto no es válido."
      : waQuery === "db"
        ? "Base de datos no configurada. No se puede abrir la conversación."
        : null;

  return (
    <div className="space-y-6">
      <PageHeader
        title={displayName(contact.firstName, contact.lastName)}
        description={[`Oportunidad #${lead.id.slice(0, 8)}`, familySummary || null].filter(Boolean).join(" · ")}
        actions={
          <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row sm:items-center">
            <LeadWhatsAppContactButton
              leadId={lead.id}
              withinSession={withinWhatsAppSession}
              isNoLead={isNoLead}
            />
            <a
              href={`tel:${contact.phone}`}
              className="inline-flex min-h-11 items-center justify-center rounded-md border border-input bg-background px-4 text-sm font-medium hover:bg-accent"
            >
              Llamar
            </a>
            {contact.email ? (
              <a
                href={`mailto:${contact.email}`}
                className="inline-flex min-h-11 items-center justify-center rounded-md border border-input bg-background px-4 text-sm font-medium hover:bg-accent"
              >
                Email
              </a>
            ) : null}
            <Link
              href="/admin/leads"
              className="inline-flex min-h-11 items-center justify-center text-sm text-muted-foreground hover:text-foreground sm:min-h-0"
            >
              ← Volver
            </Link>
          </div>
        }
      />

      <Link href={`/admin/contacts/${contact.id}`} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-sky-100 bg-sky-50 px-5 py-4 text-sm text-sky-900">
        <span><strong>Ficha de {displayName(contact.firstName, contact.lastName)}</strong><span className="ml-2 text-sky-700">Contacto, oportunidades, conversaciones y documentos</span></span>
        <span className="font-semibold">Abrir ficha →</span>
      </Link>

      {waError ? (
        <p
          role="alert"
          className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900"
        >
          {waError}
        </p>
      ) : null}

      <div className="flex flex-wrap items-center gap-2">
        <Badge>{stageLabels[lead.stage]}</Badge>
        <Badge variant="outline">
          {SCORE_BAND_LABELS[lead.scoreBand]} · {lead.score} pts
        </Badge>
        {lead.source && (
          <Badge variant="secondary" className="max-w-full truncate">
            Origen: {SOURCE_LABELS[lead.source] ?? lead.source}
          </Badge>
        )}
        {lead.stage === "LOST" && lead.lostReason ? (
          <Badge variant="outline">Motivo: {LOST_REASON_LABELS[lead.lostReason]}</Badge>
        ) : null}
        {lead.stage === "WON" && lead.enrollmentDate ? (
          <Badge variant="outline">Alta: {formatDate(`${lead.enrollmentDate}T12:00:00Z`)}</Badge>
        ) : null}
        <Badge variant="outline" title="Desde que entró hasta la primera gestión del vendedor">
          Tiempo de gestión: {lead.firstActionAt ? formatDuration((lead.firstActionAt.getTime() - lead.createdAt.getTime()) / 60_000) : "sin gestionar"}
        </Badge>
        {lead.archivedAt ? <Badge variant="warning">En el cementerio desde {formatDate(lead.archivedAt)}</Badge> : null}
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <LeadFlagsControl leadId={lead.id} responded={lead.responded} interested={lead.interested} />
        {lead.archivedAt ? <ReactivateButton leadId={lead.id} /> : lead.stage !== "WON" ? <ArchiveButton leadId={lead.id} /> : null}
        {sale ? (
          <Link href={`/admin/ventas/${sale.id}`} className="inline-flex min-h-9 items-center rounded-full border border-emerald-200 bg-emerald-50 px-3 text-sm font-medium text-emerald-800">
            Venta · {isSaleStatus(sale.status) ? SALE_STATUS_LABELS[sale.status] : sale.status} →
          </Link>
        ) : null}
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Etapa</CardTitle>
          </CardHeader>
          <CardContent className="max-w-sm">
            <StageChangeControl leadId={lead.id} stage={lead.stage} stageLabels={stageLabels} />
          </CardContent>
        </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Responsable comercial</CardTitle>
        </CardHeader>
        <CardContent>
          {canAssign ? (
            <div className="max-w-xs">
              <AssignLeadSelect
                leadId={lead.id}
                currentAssigneeId={lead.assignedToId}
                options={assignable}
              />
            </div>
          ) : (
            <AssigneeBadge
              name={assignee?.fullName ?? null}
              unassigned={!lead.assignedToId}
            />
          )}
        </CardContent>
      </Card>
      </div>

      <details className="rounded-xl border border-slate-200 bg-white px-5 py-4">
        <summary className="cursor-pointer text-sm font-medium text-slate-600">Clasificación comercial y descarte</summary>
        <div className="pt-4">
          <LeadClassificationActions
            leadId={lead.id}
            classification={lead.commercialClassification}
          />
        </div>
      </details>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="text-base"><Link href={`/admin/contacts/${contact.id}`} className="text-sky-700">Contacto · Ver ficha →</Link></CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-sm">
            <p>
              <span className="text-muted-foreground">Teléfono:</span>{" "}
              <a
                href={`tel:${contact.phone}`}
                className="font-medium text-zinc-900 underline-offset-2 hover:underline"
              >
                {displayPhone(contact.phone)}
              </a>
            </p>
            <p className="break-words">
              <span className="text-muted-foreground">Email:</span>{" "}
              {contact.email ? (
                <a
                  href={`mailto:${contact.email}`}
                  className="font-medium text-zinc-900 underline-offset-2 hover:underline"
                >
                  {contact.email}
                </a>
              ) : (
                "—"
              )}
            </p>
            <p>
              <span className="text-muted-foreground">Creado:</span>{" "}
              {formatDateTime(lead.createdAt)}
            </p>
            <p>
              <Link
                href={`/admin/leads/${lead.id}/whatsapp`}
                className="text-sm font-medium text-brand underline-offset-2 hover:underline"
              >
                Enviar mensaje en Bandeja
              </Link>
              <span className="mx-2 text-muted-foreground">·</span>
              <a
                href={`https://wa.me/${contact.phone.replace(/\D/g, "")}`}
                target="_blank"
                rel="noopener noreferrer"
                className="text-sm text-muted-foreground underline-offset-2 hover:underline"
              >
                Abrir en WhatsApp
              </a>
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">Resumen de cobertura</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-sm">
            <p>
              <span className="text-muted-foreground">Grupo:</span> {familySummary || "—"}
            </p>
            <p>
              <span className="text-muted-foreground">Ingreso:</span>{" "}
              {lead.incomeType ? INCOME_TYPE_LABELS[lead.incomeType] : "—"}
              {lead.grossSalary ? ` · bruto ${formatMoneyArs(lead.grossSalary)}` : ""}
            </p>
            <p>
              <span className="text-muted-foreground">Zona:</span> {lead.zone ?? "—"}
            </p>
            <p>
              <span className="text-muted-foreground">Cobertura actual:</span> {lead.currentCoverage ?? "—"}
            </p>
            <p>
              <span className="text-muted-foreground">Interés:</span> {providerName(lead.interestedProviderId) ?? "—"}
            </p>
            <p>
              <span className="text-muted-foreground">Cotizado:</span>{" "}
              {lead.quotedProviderId
                ? [providerName(lead.quotedProviderId), quotedPlanName, lead.quotedAmount ? formatMoneyArs(lead.quotedAmount) : null]
                    .filter(Boolean)
                    .join(" · ")
                : "—"}
              {lead.quotedAt ? <span className="text-xs text-muted-foreground"> ({formatDate(lead.quotedAt)})</span> : null}
            </p>
            {lead.consentAt && (
              <p className="text-xs text-muted-foreground">
                Consentimiento: {formatDate(lead.consentAt)}
              </p>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">Atribución</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-sm">
            {attribution ? (
              <>
                <p>
                  <span className="text-muted-foreground">Campaña:</span>{" "}
                  {attribution.firstCampaign ?? attribution.lastCampaign ?? "—"}
                </p>
                <p>
                  <span className="text-muted-foreground">Medio:</span>{" "}
                  {attribution.firstMedium ?? "—"} /{" "}
                  {attribution.firstSource ?? "—"}
                </p>
                <p>
                  <span className="text-muted-foreground">Visitor:</span>{" "}
                  {attribution.visitorId?.slice(0, 12) ?? "—"}…
                </p>
              </>
            ) : (
              <p className="text-muted-foreground">Sin datos de atribución</p>
            )}
          </CardContent>
        </Card>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Grupo familiar e ingreso</CardTitle>
          </CardHeader>
          <CardContent>
            <HealthPlanDataForm
              leadId={lead.id}
              providers={providerOptions}
              initial={{
                familyGroup: lead.familyGroup ?? [],
                incomeType: lead.incomeType,
                grossSalary: lead.grossSalary,
                currentCoverage: lead.currentCoverage,
                zone: lead.zone,
                timeline: lead.timeline,
                interestedProviderId: lead.interestedProviderId,
                observations: lead.observations,
              }}
            />
          </CardContent>
        </Card>

        <div className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Cotización</CardTitle>
            </CardHeader>
            <CardContent>
              <QuoteForm
                leadId={lead.id}
                providers={providerOptions}
                initial={{
                  quotedProviderId: lead.quotedProviderId,
                  quotedPlanId: lead.quotedPlanId,
                  quotedAmount: lead.quotedAmount,
                  enrollmentDate: lead.enrollmentDate,
                }}
              />
            </CardContent>
          </Card>

          {showHealth ? (
            <Card className="border-rose-100">
              <CardHeader>
                <CardTitle className="text-base">Preexistencias · acceso restringido</CardTitle>
                <p className="text-xs text-muted-foreground">
                  Dato de salud del cliente. Solo lo ven el vendedor asignado y gerencia. No se envía a la IA.
                </p>
              </CardHeader>
              <CardContent>
                <HealthNotesForm
                  leadId={lead.id}
                  initial={{ body: healthNote?.body ?? "", hasPreexisting: healthNote?.hasPreexisting ?? null, weightKg: healthNote?.weightKg ?? null, heightCm: healthNote?.heightCm ?? null, lastMenstruationDate: healthNote?.lastMenstruationDate ?? null }}
                />
                {healthNote?.updatedAt ? (
                  <p className="mt-2 text-xs text-muted-foreground">Actualizado {formatDateTime(healthNote.updatedAt)}</p>
                ) : null}
              </CardContent>
            </Card>
          ) : null}
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Datos del titular y pagador</CardTitle>
            <p className="text-xs text-muted-foreground">Para completar la solicitud de alta. No se envían a la IA.</p>
          </CardHeader>
          <CardContent>
            <HolderDataForm
              leadId={lead.id}
              initial={{
                holderDni: lead.holderDni,
                holderCuil: lead.holderCuil,
                holderAddress: lead.holderAddress,
                holderNationality: lead.holderNationality,
                holderMaritalStatus: lead.holderMaritalStatus,
                holderBirthDate: lead.holderBirthDate,
                holderSex: lead.holderSex,
                holderContributions: lead.holderContributions,
                payerIsHolder: lead.payerIsHolder,
                payerName: lead.payerName,
                payerEmail: lead.payerEmail,
                payerCuil: lead.payerCuil,
              }}
            />
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Comentario al administrador</CardTitle>
          </CardHeader>
          <CardContent>
            <AdminCommentForm leadId={lead.id} initial={lead.adminComment} />
          </CardContent>
        </Card>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Enviar email</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <LeadEmailComposer
              leadId={lead.id}
              contactEmail={contact.email}
              mockMode={emailMock}
              templates={emailTemplates.map((t) => ({ id: t.id, name: t.name, subject: t.subject, body: t.body }))}
              variablesHelp={`Variables: ${Object.keys(EMAIL_TEMPLATE_VARIABLES).map((v) => `{{${v}}}`).join(" ")}`}
            />
            {sentEmails.length > 0 ? (
              <ul className="space-y-2 border-t border-border pt-3">
                {sentEmails.map((e) => (
                  <li key={e.id} className="text-sm">
                    <p className="font-medium">{e.subject}</p>
                    <p className="text-xs text-muted-foreground">
                      {formatDateTime(e.createdAt)} · {e.toAddress} · {EMAIL_STATUS_LABELS[e.status] ?? e.status}
                      {e.sentByName ? ` · ${e.sentByName}` : ""}
                      {e.error ? ` · ${e.error}` : ""}
                    </p>
                  </li>
                ))}
              </ul>
            ) : null}
          </CardContent>
        </Card>

        <div className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Plantillas de WhatsApp</CardTitle>
              <p className="text-xs text-muted-foreground">
                Para escribir fuera de la ventana de 24 h. Usan los datos de la cotización.
              </p>
            </CardHeader>
            <CardContent>
              <LeadWhatsAppTemplates leadId={lead.id} templates={waTemplates} disabled={isNoLead} />
            </CardContent>
          </Card>

          <LinkedAppointments
            upcoming={agenda.upcoming}
            past={agenda.past}
            newHref={`/admin/agenda/nueva?contacto=${contact.id}&oportunidad=${lead.id}`}
          />
        </div>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Actividad</CardTitle>
        </CardHeader>
        <CardContent>
          {activityRows.length === 0 ? (
            <p className="text-sm text-muted-foreground">Sin actividad registrada</p>
          ) : (
            <ul className="space-y-3">
              {activityRows.map((a) => (
                <li key={a.id} className="border-b border-border pb-3 last:border-0">
                  <p className="text-sm">{a.description ?? a.type}</p>
                  <p className="text-xs text-muted-foreground">
                    {formatDateTime(a.createdAt)}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Notas</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <AddNoteForm leadId={lead.id} />
            {noteRows.length === 0 ? (
              <p className="text-sm text-muted-foreground">Sin notas</p>
            ) : (
              <ul className="space-y-3">
                {noteRows.map((n) => (
                  <li key={n.id} className="rounded-md bg-zinc-50 p-3 text-sm">
                    {n.body}
                    <p className="mt-1 text-xs text-muted-foreground">
                      {formatDateTime(n.createdAt)}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">Tareas</CardTitle>
          </CardHeader>
          <CardContent>
            <LeadTasksSection
              leadId={lead.id}
              leadLabel={leadLabel}
              pendingTasks={pendingTasks}
              completedTasks={completedTasks}
              assignees={taskAssignees}
              fixedAssigneeId={canChooseTaskAssignee ? null : dbUserId}
              canChooseAssignee={canChooseTaskAssignee}
            />
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

async function fetchLead(orgId: string, id: string) {
  const [row] = await db
    .select()
    .from(leads)
    .where(and(eq(leads.id, id), eq(leads.organizationId, orgId)))
    .limit(1);

  if (!row) return null;

  const contact = await db.query.contacts.findFirst({
    where: eq(contacts.id, row.contactId),
  });
  if (!contact) return null;

  const attribution = await db.query.attributions.findFirst({
    where: eq(attributions.leadId, row.id),
  });

  const assignee = row.assignedToId
    ? await db.query.users.findFirst({
        where: eq(users.id, row.assignedToId),
        columns: { id: true, fullName: true },
      })
    : null;

  const activityRows = await db
    .select()
    .from(activities)
    .where(eq(activities.leadId, row.id))
    .orderBy(desc(activities.createdAt))
    .limit(20);

  const noteRows = await db
    .select()
    .from(notes)
    .where(eq(notes.leadId, row.id))
    .orderBy(desc(notes.createdAt))
    .limit(20);

  const taskRows = await db
    .select({
      id: tasks.id,
      title: tasks.title,
      type: tasks.type,
      status: tasks.status,
      priority: tasks.priority,
      source: tasks.source,
      notes: tasks.notes,
      dueAt: tasks.dueAt,
      completedAt: tasks.completedAt,
      completedById: tasks.completedById,
      leadId: tasks.leadId,
      assignedToId: tasks.assignedToId,
      assigneeName: users.fullName,
    })
    .from(tasks)
    .leftJoin(users, eq(tasks.assignedToId, users.id))
    .where(eq(tasks.leadId, row.id))
    .orderBy(desc(tasks.createdAt))
    .limit(40);

  const contactName = displayName(contact.firstName, contact.lastName);
  const taskItems: TaskListItem[] = taskRows.map((t) => ({
    id: t.id,
    title: t.title,
    type: t.type as TaskType,
    status: t.status as TaskStatus,
    priority: t.priority as TaskPriority,
    source: (t.source ?? "MANUAL") as TaskSource,
    notes: t.notes,
    dueAt: t.dueAt,
    completedAt: t.completedAt,
    completedById: t.completedById,
    leadId: t.leadId,
    assignedToId: t.assignedToId,
    assigneeName: t.assigneeName,
    contactName,
    neighborhood: row.zone ?? null,
    isOverdue: isTaskOverdue({ status: t.status, dueAt: t.dueAt }),
  }));

  return {
    lead: row,
    contact,
    attribution,
    assignee,
    activityRows,
    noteRows,
    taskItems,
  };
}
