"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";

import { setLeadFlags, updateAdminComment, updateLeadHolderData } from "./holder-actions";

const fieldClass = "h-10 w-full rounded-md border border-input bg-background px-3 text-sm";
const labelClass = "block text-xs font-medium text-muted-foreground";

function useRun() {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  function run(fn: () => Promise<{ ok: boolean; error?: string }>, success: string, after?: () => void) {
    startTransition(async () => {
      const r = await fn();
      if (r.ok) {
        toast.success(success);
        after?.();
        router.refresh();
      } else toast.error(r.error ?? "Error");
    });
  }
  return { pending, run };
}

export type HolderData = {
  holderDni: string | null;
  holderCuil: string | null;
  holderAddress: string | null;
  holderNationality: string | null;
  holderMaritalStatus: string | null;
  holderBirthDate: string | null;
  holderSex: string | null;
  holderContributions: string | null;
  payerIsHolder: boolean;
  payerName: string | null;
  payerEmail: string | null;
  payerCuil: string | null;
};

export function ageFromBirthDate(birth: string | null, now = new Date()): number | null {
  if (!birth || !/^\d{4}-\d{2}-\d{2}$/.test(birth)) return null;
  const [y, m, d] = birth.split("-").map(Number);
  let age = now.getFullYear() - y!;
  if (now.getMonth() + 1 < m! || (now.getMonth() + 1 === m && now.getDate() < d!)) age--;
  return age >= 0 && age < 130 ? age : null;
}

export function HolderDataForm({ leadId, initial }: { leadId: string; initial: HolderData }) {
  const { pending, run } = useRun();
  const [payerIsHolder, setPayerIsHolder] = useState(initial.payerIsHolder);
  const [birth, setBirth] = useState(initial.holderBirthDate ?? "");
  const age = ageFromBirthDate(birth);
  return (
    <form className="space-y-4" action={(fd) => run(() => updateLeadHolderData(leadId, fd), "Datos del titular guardados")}>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className={labelClass}>
          DNI
          <Input name="holderDni" inputMode="numeric" maxLength={12} defaultValue={initial.holderDni ?? ""} />
        </label>
        <label className={labelClass}>
          CUIL
          <Input name="holderCuil" inputMode="numeric" maxLength={14} placeholder="11 dígitos" defaultValue={initial.holderCuil ?? ""} />
        </label>
        <label className={labelClass}>
          Fecha de nacimiento{age != null ? ` (${age} años)` : ""}
          <Input name="holderBirthDate" type="date" value={birth} onChange={(e) => setBirth(e.target.value)} />
        </label>
        <label className={labelClass}>
          Sexo
          <select name="holderSex" className={fieldClass} defaultValue={initial.holderSex ?? ""}>
            <option value="">—</option>
            <option value="F">Femenino</option>
            <option value="M">Masculino</option>
            <option value="X">X</option>
          </select>
        </label>
        <label className={labelClass}>
          Nacionalidad
          <Input name="holderNationality" maxLength={60} defaultValue={initial.holderNationality ?? ""} />
        </label>
        <label className={labelClass}>
          Estado civil
          <select name="holderMaritalStatus" className={fieldClass} defaultValue={initial.holderMaritalStatus ?? ""}>
            <option value="">—</option>
            {["Soltero/a", "Casado/a", "Unión convivencial", "Divorciado/a", "Viudo/a"].map((v) => <option key={v} value={v}>{v}</option>)}
          </select>
        </label>
        <label className={cn(labelClass, "sm:col-span-2")}>
          Domicilio
          <Input name="holderAddress" maxLength={200} defaultValue={initial.holderAddress ?? ""} />
        </label>
        <label className={labelClass}>
          Aportes mensuales del titular (ARS)
          <Input name="holderContributions" inputMode="decimal" defaultValue={initial.holderContributions ?? ""} />
        </label>
      </div>

      <fieldset className="space-y-3 rounded-md border border-border p-3">
        <legend className="px-1 text-xs font-medium text-muted-foreground">Pagador</legend>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" name="payerIsHolder" checked={payerIsHolder} onChange={(e) => setPayerIsHolder(e.target.checked)} />
          Paga el titular
        </label>
        {!payerIsHolder ? (
          <div className="grid gap-3 sm:grid-cols-3">
            <label className={labelClass}>
              Nombre del pagador
              <Input name="payerName" maxLength={120} defaultValue={initial.payerName ?? ""} />
            </label>
            <label className={labelClass}>
              Email del pagador
              <Input name="payerEmail" type="email" maxLength={160} defaultValue={initial.payerEmail ?? ""} />
            </label>
            <label className={labelClass}>
              CUIL del pagador
              <Input name="payerCuil" inputMode="numeric" maxLength={14} defaultValue={initial.payerCuil ?? ""} />
            </label>
          </div>
        ) : null}
      </fieldset>

      <Button type="submit" size="sm" disabled={pending}>
        {pending ? "Guardando…" : "Guardar datos del titular"}
      </Button>
    </form>
  );
}

export function LeadFlagsControl({ leadId, responded, interested }: { leadId: string; responded: boolean; interested: boolean }) {
  const { pending, run } = useRun();
  const chip = (on: boolean) =>
    cn("inline-flex min-h-9 items-center gap-1 rounded-full border px-3 text-sm font-medium transition", on ? "border-teal-300 bg-teal-50 text-teal-800" : "border-dashed border-slate-300 text-slate-500 hover:border-slate-400");
  return (
    <div className="flex flex-wrap gap-2">
      <button type="button" disabled={pending} aria-pressed={responded} className={chip(responded)}
        onClick={() => run(() => setLeadFlags(leadId, { responded: !responded }), responded ? "Marcado como no respondió" : "Marcado como respondió")}>
        {responded ? "✓ " : ""}Respondió
      </button>
      <button type="button" disabled={pending} aria-pressed={interested} className={chip(interested)}
        onClick={() => run(() => setLeadFlags(leadId, { interested: !interested }), interested ? "Interés quitado" : "Marcado como interesado")}>
        {interested ? "✓ " : ""}Interesado
      </button>
    </div>
  );
}

export function AdminCommentForm({ leadId, initial }: { leadId: string; initial: string | null }) {
  const { pending, run } = useRun();
  const [value, setValue] = useState(initial ?? "");
  return (
    <div className="space-y-2">
      <Textarea rows={2} maxLength={2000} value={value} onChange={(e) => setValue(e.target.value)} placeholder="Algo que administración tenga que saber para el alta o la liquidación" />
      <Button size="sm" variant="outline" disabled={pending || value === (initial ?? "")} onClick={() => run(() => updateAdminComment(leadId, value), "Comentario guardado")}>
        {pending ? "Guardando…" : "Guardar comentario"}
      </Button>
    </div>
  );
}
