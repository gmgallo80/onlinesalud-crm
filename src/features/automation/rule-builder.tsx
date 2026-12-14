"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";

import { deleteRuleAction, saveRuleAction, toggleRuleAction } from "./actions";
import { ACTION_LABELS, ACTION_TYPES, TRIGGER_LABELS, TRIGGER_TYPES, type ActionType, type TriggerType } from "./types";

export type Option = { value: string; label: string; disabled?: boolean };
export type BuilderOptions = {
  stages: Option[];
  tags: { group: string; options: Option[] }[];
  sources: Option[];
  emailTemplates: Option[];
  waTemplates: Option[];
  taskTypes: Option[];
  priorities: Option[];
};

export type RuleDraft = {
  id?: string | null;
  name: string;
  triggerType: TriggerType;
  trigger: Record<string, string>;
  actionType: ActionType;
  action: Record<string, string>;
};

const field = "h-10 w-full rounded-md border border-input bg-background px-3 text-sm";
const label = "block text-xs font-medium text-muted-foreground";

/** Ready-made rules so the team always knows the next step. */
export const PRESETS: { title: string; draft: RuleDraft }[] = [
  { title: "Primer contacto en 1 hora", draft: { name: "Primer contacto", triggerType: "LEAD_CREATED", trigger: { source: "" }, actionType: "CREATE_TASK", action: { title: "Primer contacto: llamar o escribir por WhatsApp", taskType: "CALL", priority: "HIGH", dueInHours: "1" } } },
  { title: "Seguir la cotización a las 48 h", draft: { name: "Seguimiento de cotización", triggerType: "STAGE_ENTERED", trigger: { stage: "QUOTED" }, actionType: "CREATE_TASK", action: { title: "Seguimiento de la cotización", taskType: "FOLLOW_UP", priority: "MEDIUM", dueInHours: "48" } } },
  { title: "Cotizado 3 días quieto → volver a contactar", draft: { name: "Recontactar cotizados", triggerType: "IDLE_IN_STAGE", trigger: { stage: "QUOTED", days: "3" }, actionType: "CREATE_TASK", action: { title: "Volver a contactar: cotización sin respuesta", taskType: "WHATSAPP", priority: "HIGH", dueInHours: "2" } } },
  { title: "Pedir documentación", draft: { name: "Pedido de documentación", triggerType: "STAGE_ENTERED", trigger: { stage: "DOCUMENTATION" }, actionType: "CREATE_TASK", action: { title: "Pedir DNI, recibo de sueldo y formulario firmado", taskType: "DOCUMENTATION", priority: "HIGH", dueInHours: "4" } } },
];

export function RuleBuilder({ options, initial, onDone }: { options: BuilderOptions; initial?: RuleDraft; onDone?: () => void }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [d, setD] = useState<RuleDraft>(initial ?? PRESETS[0]!.draft);
  const setT = (k: string, v: string) => setD((x) => ({ ...x, trigger: { ...x.trigger, [k]: v } }));
  const setA = (k: string, v: string) => setD((x) => ({ ...x, action: { ...x.action, [k]: v } }));

  const select = (value: string, onChange: (v: string) => void, opts: Option[], placeholder?: string) => (
    <select className={field} value={value} onChange={(e) => onChange(e.target.value)}>
      {placeholder !== undefined ? <option value="">{placeholder}</option> : null}
      {opts.map((o) => <option key={o.value} value={o.value} disabled={o.disabled}>{o.label}</option>)}
    </select>
  );
  const tagSelect = (value: string, onChange: (v: string) => void, placeholder = "Elegí una etiqueta") => (
    <select className={field} value={value} onChange={(e) => onChange(e.target.value)}>
      <option value="">{placeholder}</option>
      {options.tags.map((g) => (
        <optgroup key={g.group} label={g.group}>
          {g.options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
        </optgroup>
      ))}
    </select>
  );

  function save() {
    startTransition(async () => {
      const r = await saveRuleAction({ id: d.id ?? null, name: d.name, triggerType: d.triggerType, trigger: d.trigger, actionType: d.actionType, action: d.action });
      if (r.ok) {
        toast.success("Regla guardada");
        onDone?.();
        router.refresh();
      } else toast.error(r.error);
    });
  }

  return (
    <div className="space-y-5">
      {!initial?.id ? (
        <div className="flex flex-wrap gap-2">
          <span className="text-xs text-muted-foreground">Arrancá con una sugerencia:</span>
          {PRESETS.map((p) => (
            <button key={p.title} type="button" onClick={() => setD(p.draft)} className="rounded-full border border-teal-200 bg-teal-50 px-3 py-1 text-xs font-medium text-teal-800">{p.title}</button>
          ))}
        </div>
      ) : null}
      <label className={label}>
        Nombre
        <input className={field} value={d.name} maxLength={120} onChange={(e) => setD({ ...d, name: e.target.value })} />
      </label>
      <div className="grid gap-4 lg:grid-cols-2">
        <fieldset className="space-y-3 rounded-lg border border-border p-4">
          <legend className="px-1 text-sm font-semibold">Cuando…</legend>
          {select(d.triggerType, (v) => setD({ ...d, triggerType: v as TriggerType, trigger: {} }), TRIGGER_TYPES.map((t) => ({ value: t, label: TRIGGER_LABELS[t] })))}
          {d.triggerType === "LEAD_CREATED" ? <label className={label}>Fuente{select(d.trigger.source ?? "", (v) => setT("source", v), options.sources, "Cualquier fuente")}</label> : null}
          {d.triggerType === "STAGE_ENTERED" || d.triggerType === "IDLE_IN_STAGE" ? <label className={label}>Etapa{select(d.trigger.stage ?? "", (v) => setT("stage", v), options.stages, "Elegí la etapa")}</label> : null}
          {d.triggerType === "IDLE_IN_STAGE" ? (
            <label className={label}>Días sin movimiento<input type="number" min={1} max={365} className={field} value={d.trigger.days ?? ""} onChange={(e) => setT("days", e.target.value)} /></label>
          ) : null}
          {d.triggerType === "TAG_ADDED" ? <label className={label}>Etiqueta{tagSelect(d.trigger.tagId ?? "", (v) => setT("tagId", v))}</label> : null}
          {d.triggerType !== "TAG_ADDED" ? (
            <label className={label}>
              Solo si el contacto tiene la etiqueta
              {tagSelect(d.trigger.withTag ?? "", (v) => setT("withTag", v), "Cualquier contacto (sin filtrar)")}
            </label>
          ) : null}
        </fieldset>
        <fieldset className="space-y-3 rounded-lg border border-border p-4">
          <legend className="px-1 text-sm font-semibold">Entonces…</legend>
          {select(d.actionType, (v) => setD({ ...d, actionType: v as ActionType, action: {} }), ACTION_TYPES.map((a) => ({ value: a, label: ACTION_LABELS[a] })))}
          {d.actionType === "CREATE_TASK" ? (
            <>
              <label className={label}>Título de la tarea<input className={field} maxLength={160} value={d.action.title ?? ""} onChange={(e) => setA("title", e.target.value)} /></label>
              <div className="grid grid-cols-3 gap-2">
                <label className={label}>Tipo{select(d.action.taskType ?? "FOLLOW_UP", (v) => setA("taskType", v), options.taskTypes)}</label>
                <label className={label}>Prioridad{select(d.action.priority ?? "MEDIUM", (v) => setA("priority", v), options.priorities)}</label>
                <label className={label}>Vence en (horas)<input type="number" min={0} max={2160} className={field} value={d.action.dueInHours ?? "24"} onChange={(e) => setA("dueInHours", e.target.value)} /></label>
              </div>
              <p className="text-xs text-muted-foreground">Se asigna al vendedor de la oportunidad y aparece en su Inicio y en Tareas.</p>
            </>
          ) : null}
          {d.actionType === "ADD_TAG" || d.actionType === "REMOVE_TAG" ? <label className={label}>Etiqueta{tagSelect(d.action.tagId ?? "", (v) => setA("tagId", v))}</label> : null}
          {d.actionType === "SEND_EMAIL" ? <label className={label}>Plantilla de email{select(d.action.templateId ?? "", (v) => setA("templateId", v), options.emailTemplates, "Elegí la plantilla")}</label> : null}
          {d.actionType === "SEND_WHATSAPP" ? (
            <label className={label}>
              Plantilla de WhatsApp{select(d.action.templateKey ?? "", (v) => setA("templateKey", v), options.waTemplates, "Elegí la plantilla")}
              <span className="mt-1 block">Solo se envían las aprobadas por Meta; las demás quedan registradas como omitidas.</span>
            </label>
          ) : null}
        </fieldset>
      </div>
      <div className="flex gap-2">
        <Button type="button" onClick={save} disabled={pending}>{pending ? "Guardando…" : "Guardar regla"}</Button>
        {onDone ? <Button type="button" variant="outline" onClick={onDone}>Cancelar</Button> : null}
      </div>
    </div>
  );
}

export type RuleRow = { id: string; name: string; summary: string; isActive: boolean; runCount: number; lastRunAt: string | null; draft: RuleDraft };

export function RulesList({ rules, options }: { rules: RuleRow[]; options: BuilderOptions }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [editing, setEditing] = useState<string | null>(null);
  const [creating, setCreating] = useState(rules.length === 0);
  const [armed, setArmed] = useState<string | null>(null);

  function run(fn: () => Promise<{ ok: boolean; error?: string }>, msg: string) {
    startTransition(async () => {
      const r = await fn();
      if (r.ok) {
        toast.success(msg);
        router.refresh();
      } else toast.error(r.error ?? "Error");
    });
  }

  return (
    <div className="space-y-4">
      {creating ? (
        <div className="rounded-xl border border-teal-200 bg-white p-5">
          <h3 className="mb-4 font-semibold">Nueva regla</h3>
          <RuleBuilder options={options} onDone={rules.length ? () => setCreating(false) : undefined} />
        </div>
      ) : (
        <Button type="button" onClick={() => setCreating(true)}>+ Nueva regla</Button>
      )}
      {rules.map((r) => (
        <div key={r.id} className={`rounded-xl border border-slate-200 bg-white p-4 ${r.isActive ? "" : "opacity-60"}`}>
          {editing === r.id ? (
            <RuleBuilder options={options} initial={r.draft} onDone={() => setEditing(null)} />
          ) : (
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="font-semibold text-slate-900">{r.name}</p>
                <p className="mt-0.5 text-sm text-slate-600">{r.summary}</p>
                <p className="mt-1 text-xs text-slate-400">{r.runCount} ejecuciones{r.lastRunAt ? ` · última ${r.lastRunAt}` : ""}</p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <label className="flex items-center gap-1 text-sm">
                  <input type="checkbox" checked={r.isActive} disabled={pending} onChange={(e) => run(() => toggleRuleAction(r.id, e.target.checked), e.target.checked ? "Regla activada" : "Regla pausada")} /> Activa
                </label>
                <button type="button" className="rounded-md border px-3 py-1.5 text-sm" onClick={() => setEditing(r.id)}>Editar</button>
                <button
                  type="button"
                  disabled={pending}
                  onBlur={() => setArmed(null)}
                  onClick={() => (armed === r.id ? run(() => deleteRuleAction(r.id), "Regla borrada") : setArmed(r.id))}
                  className={armed === r.id ? "rounded-md bg-red-600 px-3 py-1.5 text-sm font-semibold text-white" : "rounded-md px-3 py-1.5 text-sm text-red-700"}
                >
                  {armed === r.id ? "¿Seguro? Borrar" : "Borrar"}
                </button>
              </div>
            </div>
          )}
        </div>
      ))}
    </div>
  );
}
