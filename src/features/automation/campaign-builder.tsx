"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

import { previewAudienceAction, runCampaignAction } from "./actions";
import type { BuilderOptions } from "./rule-builder";
import { AUDIENCE_SEGMENTS, AUDIENCE_SEGMENT_LABELS, type AudienceSegment } from "./types";

const field = "h-10 w-full rounded-md border border-input bg-background px-3 text-sm";
const label = "block text-xs font-medium text-muted-foreground";

type Channel = "EMAIL" | "WHATSAPP" | "TASK";
const CHANNELS: { value: Channel; label: string; hint: string }[] = [
  { value: "TASK", label: "Tareas para los vendedores", hint: "Cada vendedor recibe una tarea por contacto (por ejemplo, llamar)." },
  { value: "EMAIL", label: "Email con plantilla", hint: "Solo a contactos con email. Usa las variables de la plantilla." },
  { value: "WHATSAPP", label: "Plantilla de WhatsApp", hint: "Solo plantillas aprobadas por Meta." },
];

export function CampaignBuilder({ options }: { options: BuilderOptions }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [name, setName] = useState("");
  const [include, setInclude] = useState<string[]>([]);
  const [exclude, setExclude] = useState<string[]>([]);
  const [match, setMatch] = useState<"any" | "all">("any");
  const [includeArchived, setIncludeArchived] = useState(false);
  const [segments, setSegments] = useState<AudienceSegment[]>([]);
  const [channel, setChannel] = useState<Channel>("TASK");
  const [action, setAction] = useState<Record<string, string>>({ title: "Contactar por campaña", taskType: "CALL", priority: "MEDIUM", dueInHours: "24" });
  const [preview, setPreview] = useState<{ total: number; withEmail: number; sample: { id: string; name: string }[] } | null>(null);
  const [armed, setArmed] = useState(false);

  const audience = { include, exclude, match, includeArchived, segments };
  const ready = include.length > 0 || segments.length > 0;
  const toggle = (list: string[], set: (v: string[]) => void, id: string) => {
    set(list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);
    setPreview(null);
    setArmed(false);
  };

  function doPreview() {
    startTransition(async () => {
      const r = await previewAudienceAction(audience);
      if (r.ok) setPreview({ total: r.total, withEmail: r.withEmail, sample: r.sample });
      else toast.error(r.error);
    });
  }

  function send() {
    if (!armed) return setArmed(true);
    startTransition(async () => {
      const r = await runCampaignAction({ name, channel, audience, action });
      setArmed(false);
      if (r.ok) {
        toast.success(`Campaña lista: ${r.sent} enviados, ${r.skipped} omitidos, ${r.failed} con error`);
        router.push(`/admin/automatizacion/campanas/${r.id}`);
      } else toast.error(r.error);
    });
  }

  const chips = (list: string[], set: (v: string[]) => void, tone: "include" | "exclude") =>
    options.tags.map((g) => (
      <div key={g.group} className="space-y-1">
        <p className="text-xs text-muted-foreground">{g.group}</p>
        <div className="flex flex-wrap gap-1.5">
          {g.options.map((t) => {
            const on = list.includes(t.value);
            return (
              <button
                key={t.value}
                type="button"
                aria-pressed={on}
                onClick={() => toggle(list, set, t.value)}
                className={cn(
                  "rounded-full border px-2.5 py-1 text-xs font-medium",
                  on ? (tone === "include" ? "border-teal-300 bg-teal-50 text-teal-800" : "border-red-200 bg-red-50 text-red-800") : "border-dashed border-slate-300 text-slate-500"
                )}
              >
                {on ? (tone === "include" ? "✓ " : "✕ ") : ""}
                {t.label}
              </button>
            );
          })}
        </div>
      </div>
    ));

  return (
    <div className="space-y-5 rounded-xl border border-slate-200 bg-white p-5">
      <label className={label}>
        Nombre de la campaña
        <input className={field} value={name} maxLength={120} onChange={(e) => setName(e.target.value)} placeholder="Ej. Monotributistas sin cotizar — diciembre" />
      </label>

      <section className="space-y-2 rounded-lg border border-teal-200 bg-teal-50/40 p-3">
        <h3 className="text-sm font-semibold">Recontactar del embudo</h3>
        <p className="text-xs text-muted-foreground">
          Personas que quedaron afuera. Se dejan de lado las que ya tienen una oportunidad en curso o son clientes. Los que acepten vuelven al embudo como <strong>Recontactados</strong> desde el resultado de la campaña.
        </p>
        <div className="flex flex-wrap gap-2">
          {AUDIENCE_SEGMENTS.map((seg) => {
            const on = segments.includes(seg);
            return (
              <button
                key={seg}
                type="button"
                aria-pressed={on}
                onClick={() => { setSegments(on ? segments.filter((x) => x !== seg) : [...segments, seg]); setPreview(null); setArmed(false); }}
                className={cn("rounded-full border px-3 py-1.5 text-xs font-medium", on ? "border-teal-400 bg-teal-100 text-teal-900" : "border-dashed border-slate-300 text-slate-600")}
              >
                {on ? "✓ " : ""}{AUDIENCE_SEGMENT_LABELS[seg]}
              </button>
            );
          })}
        </div>
        {segments.length ? <p className="text-xs text-muted-foreground">Si además elegís etiquetas abajo, tienen que cumplir las dos cosas.</p> : null}
      </section>

      <div className="grid gap-5 lg:grid-cols-2">
        <section className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-semibold">{segments.length ? "Y con estas etiquetas (opcional)" : "Contactos con estas etiquetas"}</h3>
            <select className="h-8 rounded-md border px-2 text-xs" value={match} onChange={(e) => { setMatch(e.target.value as "any" | "all"); setPreview(null); }}>
              <option value="any">Alguna de ellas</option>
              <option value="all">Todas</option>
            </select>
          </div>
          {options.tags.length ? chips(include, setInclude, "include") : <p className="text-xs text-muted-foreground">Todavía no hay etiquetas (Configuración → Etiquetas).</p>}
        </section>
        <section className="space-y-3">
          <h3 className="text-sm font-semibold">Excluir los que tengan</h3>
          {chips(exclude, setExclude, "exclude")}
          {!segments.length ? (
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={includeArchived} onChange={(e) => { setIncludeArchived(e.target.checked); setPreview(null); }} /> Incluir contactos con oportunidades archivadas
            </label>
          ) : null}
        </section>
      </div>

      <div className="flex flex-wrap items-center gap-3 rounded-lg bg-slate-50 p-3 text-sm">
        <Button type="button" variant="outline" disabled={pending || !ready} onClick={doPreview}>Ver cuántos son</Button>
        {preview ? (
          <span>
            <strong>{preview.total}</strong> contactos · {preview.withEmail} con email
            {preview.sample.length ? <span className="text-slate-500"> · {preview.sample.map((s) => s.name).join(", ")}{preview.total > preview.sample.length ? "…" : ""}</span> : null}
          </span>
        ) : <span className="text-slate-500">Elegí un grupo del embudo o etiquetas y mirá el alcance antes de enviar.</span>}
      </div>

      <section className="space-y-3">
        <h3 className="text-sm font-semibold">Qué hacer</h3>
        <div className="grid gap-2 sm:grid-cols-3">
          {CHANNELS.map((c) => (
            <button
              key={c.value}
              type="button"
              onClick={() => { setChannel(c.value); setArmed(false); setAction(c.value === "TASK" ? { title: "Contactar por campaña", taskType: "CALL", priority: "MEDIUM", dueInHours: "24" } : {}); }}
              className={cn("rounded-lg border p-3 text-left text-sm", channel === c.value ? "border-teal-400 bg-teal-50" : "border-slate-200")}
            >
              <span className="font-medium">{c.label}</span>
              <span className="mt-1 block text-xs text-slate-500">{c.hint}</span>
            </button>
          ))}
        </div>
        {channel === "TASK" ? (
          <div className="grid gap-2 sm:grid-cols-4">
            <label className={cn(label, "sm:col-span-2")}>Título<input className={field} value={action.title ?? ""} maxLength={160} onChange={(e) => setAction({ ...action, title: e.target.value })} /></label>
            <label className={label}>Tipo<select className={field} value={action.taskType ?? "CALL"} onChange={(e) => setAction({ ...action, taskType: e.target.value })}>{options.taskTypes.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</select></label>
            <label className={label}>Vence en (horas)<input type="number" min={0} max={2160} className={field} value={action.dueInHours ?? "24"} onChange={(e) => setAction({ ...action, dueInHours: e.target.value })} /></label>
          </div>
        ) : null}
        {channel === "EMAIL" ? (
          <label className={label}>Plantilla de email<select className={field} value={action.templateId ?? ""} onChange={(e) => setAction({ templateId: e.target.value })}><option value="">Elegí la plantilla</option>{options.emailTemplates.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</select></label>
        ) : null}
        {channel === "WHATSAPP" ? (
          <label className={label}>Plantilla de WhatsApp<select className={field} value={action.templateKey ?? ""} onChange={(e) => setAction({ templateKey: e.target.value })}><option value="">Elegí la plantilla</option>{options.waTemplates.map((o) => <option key={o.value} value={o.value} disabled={o.disabled}>{o.label}</option>)}</select></label>
        ) : null}
      </section>

      <div className="flex flex-wrap items-center gap-3">
        <Button type="button" onClick={send} disabled={pending || !ready} variant={armed ? "destructive" : "default"} onBlur={() => setArmed(false)}>
          {pending ? "Enviando…" : armed ? `¿Confirmás? ${preview ? `${preview.total} contactos` : ""}` : "Enviar campaña"}
        </Button>
        <span className="text-xs text-muted-foreground">Máximo 500 contactos por campaña. Mientras el email y WhatsApp estén en modo prueba no sale nada real.</span>
      </div>
    </div>
  );
}
