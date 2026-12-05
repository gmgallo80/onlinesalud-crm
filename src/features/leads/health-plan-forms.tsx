"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  saveLeadHealthNotes,
  sendLeadEmailAction,
  sendLeadWhatsAppTemplateAction,
  updateContactEmail,
  updateLeadHealthPlanData,
  updateLeadQuote,
} from "@/features/leads/health-plan-actions";
import type { WhatsAppTemplateKey } from "@/integrations/whatsapp/templates";
import {
  FAMILY_RELATION_LABELS,
  INCOME_TYPE_LABELS,
  INCOME_TYPES_LIST,
  TIMELINE_LABELS,
  type FamilyMember,
  type FamilyRelation,
  type IncomeType,
  type Timeline,
} from "@/types";

export type ProviderOption = { id: string; name: string; plans: { id: string; name: string }[] };

const RELATIONS = Object.keys(FAMILY_RELATION_LABELS) as FamilyRelation[];
const TIMELINES = Object.keys(TIMELINE_LABELS) as Timeline[];
const fieldClass = "h-10 w-full rounded-md border border-input bg-background px-3 text-sm";
const labelClass = "block text-xs font-medium text-muted-foreground";

function useAction() {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  function run(fn: () => Promise<{ ok: boolean; error?: string }>, success: string) {
    startTransition(async () => {
      const result = await fn();
      if (result.ok) {
        toast.success(success);
        router.refresh();
      } else toast.error(result.error ?? "Error");
    });
  }
  return { pending, run };
}

// ─── Grupo familiar e ingreso ────────────────────────────────────────────────

export function HealthPlanDataForm({
  leadId,
  initial,
  providers,
}: {
  leadId: string;
  initial: {
    familyGroup: FamilyMember[];
    incomeType: IncomeType | null;
    grossSalary: string | null;
    currentCoverage: string | null;
    zone: string | null;
    timeline: Timeline | null;
    interestedProviderId: string | null;
    observations: string | null;
  };
  providers: ProviderOption[];
}) {
  const { pending, run } = useAction();
  const [members, setMembers] = useState<FamilyMember[]>(
    initial.familyGroup.length ? initial.familyGroup : [{ relation: "TITULAR", age: null }]
  );
  const [incomeType, setIncomeType] = useState<string>(initial.incomeType ?? "");
  const showSalary = incomeType === "RELACION_DEPENDENCIA" || incomeType === "SERVICIO_DOMESTICO";

  function update(i: number, patch: Partial<FamilyMember>) {
    setMembers((list) => list.map((m, j) => (j === i ? { ...m, ...patch } : m)));
  }

  return (
    <form
      className="space-y-4"
      action={(fd) => run(() => updateLeadHealthPlanData(leadId, fd), "Datos guardados")}
    >
      <fieldset className="space-y-2">
        <legend className="text-sm font-medium">Grupo familiar a cubrir</legend>
        {members.map((m, i) => (
          <div key={i} className="grid grid-cols-[1fr_5rem_auto] items-end gap-2 sm:grid-cols-[10rem_5rem_1fr_auto]">
            <label className={labelClass}>
              Relación
              <select
                name={`family_relation_${i}`}
                className={fieldClass}
                value={m.relation}
                onChange={(e) => update(i, { relation: e.target.value as FamilyRelation })}
              >
                {RELATIONS.map((r) => (
                  <option key={r} value={r}>
                    {FAMILY_RELATION_LABELS[r]}
                  </option>
                ))}
              </select>
            </label>
            <label className={labelClass}>
              Edad
              <input
                name={`family_age_${i}`}
                type="number"
                min={0}
                max={110}
                inputMode="numeric"
                className={fieldClass}
                value={m.age ?? ""}
                onChange={(e) => update(i, { age: e.target.value === "" ? null : Number(e.target.value) })}
              />
            </label>
            <label className={`${labelClass} hidden sm:block`}>
              Nombre (opcional)
              <input
                name={`family_name_${i}`}
                className={fieldClass}
                maxLength={80}
                value={m.name ?? ""}
                onChange={(e) => update(i, { name: e.target.value })}
              />
            </label>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              aria-label="Quitar persona"
              disabled={members.length === 1}
              onClick={() => setMembers((list) => list.filter((_, j) => j !== i))}
            >
              ✕
            </Button>
          </div>
        ))}
        {members.length < 12 ? (
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setMembers((list) => [...list, { relation: list.some((x) => x.relation === "CONYUGE") ? "HIJO" : "CONYUGE", age: null }])}
          >
            + Agregar persona
          </Button>
        ) : null}
      </fieldset>

      <div className="grid gap-3 sm:grid-cols-2">
        <label className={labelClass}>
          Tipo de ingreso
          <select name="incomeType" className={fieldClass} value={incomeType} onChange={(e) => setIncomeType(e.target.value)}>
            <option value="">Sin definir</option>
            {INCOME_TYPES_LIST.map((t) => (
              <option key={t} value={t}>
                {INCOME_TYPE_LABELS[t]}
              </option>
            ))}
          </select>
        </label>
        {showSalary ? (
          <label className={labelClass}>
            Sueldo bruto mensual (para aportes)
            <Input name="grossSalary" inputMode="decimal" placeholder="Ej. 1.200.000" defaultValue={initial.grossSalary ?? ""} />
          </label>
        ) : (
          <input type="hidden" name="grossSalary" value="" />
        )}
        <label className={labelClass}>
          Obra social / prepaga actual
          <Input name="currentCoverage" maxLength={120} defaultValue={initial.currentCoverage ?? ""} />
        </label>
        <label className={labelClass}>
          Zona / localidad
          <Input name="zone" maxLength={80} defaultValue={initial.zone ?? ""} />
        </label>
        <label className={labelClass}>
          Prepaga de interés
          <select name="interestedProviderId" className={fieldClass} defaultValue={initial.interestedProviderId ?? ""}>
            <option value="">Sin preferencia</option>
            {providers.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </label>
        <label className={labelClass}>
          Plazo
          <select name="timeline" className={fieldClass} defaultValue={initial.timeline ?? ""}>
            <option value="">Sin definir</option>
            {TIMELINES.map((t) => (
              <option key={t} value={t}>
                {TIMELINE_LABELS[t]}
              </option>
            ))}
          </select>
        </label>
      </div>
      <label className={labelClass}>
        Observaciones
        <Textarea name="observations" rows={3} maxLength={4000} defaultValue={initial.observations ?? ""} />
      </label>
      <Button type="submit" size="sm" disabled={pending}>
        {pending ? "Guardando…" : "Guardar datos"}
      </Button>
    </form>
  );
}

// ─── Cotización ──────────────────────────────────────────────────────────────

export function QuoteForm({
  leadId,
  initial,
  providers,
}: {
  leadId: string;
  initial: {
    quotedProviderId: string | null;
    quotedPlanId: string | null;
    quotedAmount: string | null;
    enrollmentDate: string | null;
  };
  providers: ProviderOption[];
}) {
  const { pending, run } = useAction();
  const [providerId, setProviderId] = useState(initial.quotedProviderId ?? "");
  const plans = useMemo(() => providers.find((p) => p.id === providerId)?.plans ?? [], [providers, providerId]);

  return (
    <form className="space-y-3" action={(fd) => run(() => updateLeadQuote(leadId, fd), "Cotización guardada")}>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className={labelClass}>
          Prepaga
          <select name="quotedProviderId" className={fieldClass} value={providerId} onChange={(e) => setProviderId(e.target.value)}>
            <option value="">Sin cotizar</option>
            {providers.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </label>
        <label className={labelClass}>
          Plan
          <select
            key={providerId}
            name="quotedPlanId"
            className={fieldClass}
            defaultValue={providerId === initial.quotedProviderId ? initial.quotedPlanId ?? "" : ""}
            disabled={!providerId}
          >
            <option value="">Sin plan</option>
            {plans.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </label>
        <label className={labelClass}>
          Valor mensual cotizado (ARS)
          <Input name="quotedAmount" inputMode="decimal" placeholder="Ej. 185.000" defaultValue={initial.quotedAmount ?? ""} />
        </label>
        <label className={labelClass}>
          Fecha de alta
          <Input name="enrollmentDate" type="date" defaultValue={initial.enrollmentDate ?? ""} />
        </label>
      </div>
      <Button type="submit" size="sm" disabled={pending}>
        {pending ? "Guardando…" : "Guardar cotización"}
      </Button>
    </form>
  );
}

// ─── Preexistencias (restringido) ────────────────────────────────────────────

export function HealthNotesForm({
  leadId,
  initial,
}: {
  leadId: string;
  initial: { body: string; hasPreexisting: boolean | null; weightKg?: string | null; heightCm?: number | null; lastMenstruationDate?: string | null };
}) {
  const { pending, run } = useAction();
  const [body, setBody] = useState(initial.body);
  const [weight, setWeight] = useState(initial.weightKg ?? "");
  const [height, setHeight] = useState(initial.heightCm != null ? String(initial.heightCm) : "");
  const [fum, setFum] = useState(initial.lastMenstruationDate ?? "");
  const w = Number(weight.replace(",", "."));
  const h = Number(height);
  const imc = w > 0 && h > 0 ? w / ((h / 100) * (h / 100)) : null;
  const imcLabel = imc == null ? null : `${imc.toFixed(1)} (${imc < 18.5 ? "bajo peso" : imc < 25 ? "normal" : imc < 30 ? "sobrepeso" : "obesidad"})`;
  const [has, setHas] = useState<string>(initial.hasPreexisting == null ? "" : initial.hasPreexisting ? "yes" : "no");
  return (
    <div className="space-y-3">
      <label className={labelClass}>
        ¿Declara preexistencias?
        <select className={fieldClass} value={has} onChange={(e) => setHas(e.target.value)}>
          <option value="">Sin consultar</option>
          <option value="no">No</option>
          <option value="yes">Sí</option>
        </select>
      </label>
      <div className="grid gap-3 sm:grid-cols-3">
        <label className={labelClass}>
          Peso (kg)
          <Input inputMode="decimal" value={weight} onChange={(e) => setWeight(e.target.value)} />
        </label>
        <label className={labelClass}>
          Altura (cm)
          <Input inputMode="numeric" value={height} onChange={(e) => setHeight(e.target.value)} />
        </label>
        <label className={labelClass}>
          Fecha última menstruación
          <Input type="date" value={fum} onChange={(e) => setFum(e.target.value)} />
        </label>
      </div>
      {imcLabel ? <p className="text-xs text-muted-foreground">IMC: {imcLabel}</p> : null}
      <label className={labelClass}>
        Detalle (solo lo necesario para la declaración jurada)
        <Textarea rows={3} maxLength={4000} value={body} onChange={(e) => setBody(e.target.value)} />
      </label>
      <Button
        size="sm"
        disabled={pending}
        onClick={() =>
          run(
            () => saveLeadHealthNotes(leadId, { body, hasPreexisting: has === "" ? null : has === "yes", weightKg: weight, heightCm: height, lastMenstruationDate: fum }),
            "Datos de salud guardados"
          )
        }
      >
        {pending ? "Guardando…" : "Guardar"}
      </Button>
    </div>
  );
}

// ─── Email ───────────────────────────────────────────────────────────────────

export type EmailTemplateOption = { id: string; name: string; subject: string; body: string };

export function LeadEmailComposer({
  leadId,
  contactEmail,
  templates,
  mockMode,
  variablesHelp,
}: {
  leadId: string;
  contactEmail: string | null;
  templates: EmailTemplateOption[];
  mockMode: boolean;
  variablesHelp: string;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [email, setEmail] = useState(contactEmail ?? "");
  const [templateId, setTemplateId] = useState("");
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");

  function pick(id: string) {
    setTemplateId(id);
    const t = templates.find((x) => x.id === id);
    if (t) {
      setSubject(t.subject);
      setBody(t.body);
    }
  }

  function saveEmail() {
    startTransition(async () => {
      const r = await updateContactEmail(leadId, email);
      if (r.ok) {
        toast.success("Email del contacto guardado");
        router.refresh();
      } else toast.error(r.error);
    });
  }

  function send() {
    startTransition(async () => {
      const r = await sendLeadEmailAction({ leadId, templateId: templateId || null, subject, body });
      if (!r.ok) {
        toast.error(r.error);
        return;
      }
      if (r.status === "MOCK") toast.message("Email registrado en modo prueba (SMTP no configurado)");
      else toast.success("Email enviado");
      if (r.missing.length) toast.warning(`Variables sin dato: ${r.missing.join(", ")}`);
      setTemplateId("");
      setSubject("");
      setBody("");
      router.refresh();
    });
  }

  if (!contactEmail) {
    return (
      <div className="space-y-2">
        <p className="text-sm text-muted-foreground">El contacto no tiene email. Cargalo para poder escribirle.</p>
        <div className="flex gap-2">
          <Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="cliente@mail.com" />
          <Button size="sm" disabled={pending || !email.trim()} onClick={saveEmail}>
            Guardar
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {mockMode ? (
        <p className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
          Modo prueba: el email se registra en la ficha pero no se envía hasta configurar SMTP.
        </p>
      ) : null}
      <p className="text-xs text-muted-foreground">Para: {contactEmail}</p>
      <label className={labelClass}>
        Plantilla
        <select className={fieldClass} value={templateId} onChange={(e) => pick(e.target.value)}>
          <option value="">Email libre…</option>
          {templates.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name}
            </option>
          ))}
        </select>
      </label>
      <label className={labelClass}>
        Asunto
        <Input value={subject} maxLength={200} onChange={(e) => setSubject(e.target.value)} />
      </label>
      <label className={labelClass}>
        Texto
        <Textarea rows={8} maxLength={20000} value={body} onChange={(e) => setBody(e.target.value)} />
      </label>
      <p className="text-xs text-muted-foreground">{variablesHelp}</p>
      <Button size="sm" disabled={pending || !subject.trim() || !body.trim()} onClick={send}>
        {pending ? "Enviando…" : mockMode ? "Registrar email (prueba)" : "Enviar email"}
      </Button>
    </div>
  );
}

// ─── Plantillas de WhatsApp ──────────────────────────────────────────────────

export function LeadWhatsAppTemplates({
  leadId,
  templates,
  disabled,
}: {
  leadId: string;
  templates: { key: WhatsAppTemplateKey; label: string; approved: boolean }[];
  disabled?: boolean;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const approved = templates.filter((t) => t.approved);

  function send(key: WhatsAppTemplateKey) {
    startTransition(async () => {
      const r = await sendLeadWhatsAppTemplateAction(leadId, key);
      if (r.ok) {
        toast.success("Plantilla enviada");
        router.refresh();
      } else toast.error(r.error);
    });
  }

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-2">
        {templates.map((t) => (
          <Button
            key={t.key}
            size="sm"
            variant="outline"
            disabled={pending || disabled || !t.approved}
            title={t.approved ? undefined : "Plantilla pendiente de aprobación en Meta"}
            onClick={() => send(t.key)}
          >
            {t.label}
          </Button>
        ))}
      </div>
      {approved.length === 0 ? (
        <p className="text-xs text-muted-foreground">
          Ninguna plantilla está aprobada todavía. Se activan con las variables WHATSAPP_TPL_…_APPROVED=true.
        </p>
      ) : null}
    </div>
  );
}
