"use client";

import { useState, useTransition } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { saveAssistantSettingsAction } from "@/features/assistant/actions";
import type { AssistantOrgSettings } from "@/features/assistant/org-settings";

export function AssistantSettingsForms({
  section,
  settings,
}: {
  section: "general" | "horarios" | "respuestas" | "modelos" | "costos";
  settings: AssistantOrgSettings;
}) {
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<string | null>(null);

  if (section === "general") {
    return (
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          const fd = new FormData(e.currentTarget);
          start(async () => {
            const res = await saveAssistantSettingsAction({
              aiMode: String(fd.get("aiMode")) as AssistantOrgSettings["aiMode"],
              testPhone: String(fd.get("testPhone") || ""),
            });
            setMsg(res.ok ? "Guardado" : res.error);
          });
        }}
      >
        <Label htmlFor="aiMode">AI_MODE</Label>
        <select
          id="aiMode"
          name="aiMode"
          defaultValue={settings.aiMode}
          className="flex h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
        >
          <option value="OFF">OFF</option>
          <option value="SUGGESTIONS">SUGGESTIONS</option>
          <option value="AUTO_AFTER_HOURS">AUTO_AFTER_HOURS</option>
          <option value="TEST_ONLY">Prueba por WhatsApp · solo mi número</option>
        </select>
        <Label htmlFor="testPhone">WhatsApp de prueba</Label>
        <Input id="testPhone" name="testPhone" type="tel" defaultValue={settings.testPhone ?? ""} placeholder="+54 9 11 …" />
        <p className="text-xs text-muted-foreground">El modo de prueba responde solo a este número, a cualquier hora. Los demás contactos no reciben respuestas automáticas de la IA. La conversación debe estar en atención por IA; si pedís un asesor, la IA se pausa.</p>
        <Button type="submit" disabled={pending} size="sm">
          Guardar
        </Button>
        {msg && <p className="text-xs text-muted-foreground">{msg}</p>}
      </form>
    );
  }

  if (section === "horarios") {
    return (
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          const fd = new FormData(e.currentTarget);
          start(async () => {
            const res = await saveAssistantSettingsAction({
              businessHours: {
                ...settings.businessHours,
                timezone: String(fd.get("timezone") || settings.businessHours.timezone),
              },
            });
            setMsg(res.ok ? "Guardado" : res.error);
          });
        }}
      >
        <Label htmlFor="timezone">Timezone</Label>
        <Input
          id="timezone"
          name="timezone"
          defaultValue={settings.businessHours.timezone}
        />
        <p className="text-xs text-muted-foreground">
          Días actuales: lun–vie 09:00–18:00 (editable vía JSON settings avanzado en iteraciones).
        </p>
        <Button type="submit" disabled={pending} size="sm">
          Guardar timezone
        </Button>
        {msg && <p className="text-xs text-muted-foreground">{msg}</p>}
      </form>
    );
  }

  if (section === "respuestas") {
    return (
      <form
        className="space-y-2"
        onSubmit={(e) => {
          e.preventDefault();
          const fd = new FormData(e.currentTarget);
          start(async () => {
            const res = await saveAssistantSettingsAction({
              deterministicReplies: {
                ...settings.deterministicReplies,
                outOfScope: String(fd.get("outOfScope")),
              },
            });
            setMsg(res.ok ? "Guardado" : res.error);
          });
        }}
      >
        <Label htmlFor="outOfScope">OUT_OF_SCOPE</Label>
        <textarea
          id="outOfScope"
          name="outOfScope"
          rows={3}
          defaultValue={
            settings.deterministicReplies?.outOfScope ??
            "Soy el asistente virtual de Opciones de Salud..."
          }
          className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
        />
        <Button type="submit" disabled={pending} size="sm">
          Guardar
        </Button>
        {msg && <p className="text-xs text-muted-foreground">{msg}</p>}
      </form>
    );
  }

  if (section === "modelos") {
    return (
      <form
        className="space-y-2"
        onSubmit={(e) => {
          e.preventDefault();
          const fd = new FormData(e.currentTarget);
          start(async () => {
            const res = await saveAssistantSettingsAction({
              models: {
                defaultModel: String(fd.get("defaultModel")),
                classificationModel:
                  String(fd.get("classificationModel") || "") || undefined,
                generationModel:
                  String(fd.get("generationModel") || "") || undefined,
              },
            });
            setMsg(res.ok ? "Guardado" : res.error);
          });
        }}
      >
        <Label htmlFor="defaultModel">Modelo económico único</Label>
        <Input
          id="defaultModel"
          name="defaultModel"
          defaultValue={settings.models.defaultModel}
        />
        <Label htmlFor="classificationModel">Classification (opcional)</Label>
        <Input
          id="classificationModel"
          name="classificationModel"
          defaultValue={settings.models.classificationModel ?? ""}
          placeholder="Vacío = usa modelo único"
        />
        <Label htmlFor="generationModel">Generation (opcional)</Label>
        <Input
          id="generationModel"
          name="generationModel"
          defaultValue={settings.models.generationModel ?? ""}
          placeholder="Vacío = usa modelo único"
        />
        <Button type="submit" disabled={pending} size="sm">
          Guardar
        </Button>
        {msg && <p className="text-xs text-muted-foreground">{msg}</p>}
      </form>
    );
  }

  return (
    <form
      className="space-y-2"
      onSubmit={(e) => {
        e.preventDefault();
        const fd = new FormData(e.currentTarget);
        start(async () => {
          const res = await saveAssistantSettingsAction({
            budget: {
              monthlyAiBudgetUsd: Number(fd.get("monthlyAiBudgetUsd")),
              warningThresholdPercent: Number(fd.get("warningThresholdPercent")),
              hardLimitEnabled: fd.get("hardLimitEnabled") === "on",
            },
          });
          setMsg(res.ok ? "Guardado" : res.error);
        });
      }}
    >
      <Label htmlFor="monthlyAiBudgetUsd">Presupuesto mensual USD</Label>
      <Input
        id="monthlyAiBudgetUsd"
        name="monthlyAiBudgetUsd"
        type="number"
        step="0.01"
        defaultValue={settings.budget.monthlyAiBudgetUsd}
      />
      <Label htmlFor="warningThresholdPercent">Warning %</Label>
      <Input
        id="warningThresholdPercent"
        name="warningThresholdPercent"
        type="number"
        defaultValue={settings.budget.warningThresholdPercent}
      />
      <label className="flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          name="hardLimitEnabled"
          defaultChecked={settings.budget.hardLimitEnabled}
        />
        Hard limit enabled (fail-safe → handoff)
      </label>
      <Button type="submit" disabled={pending} size="sm">
        Guardar presupuesto
      </Button>
      {msg && <p className="text-xs text-muted-foreground">{msg}</p>}
    </form>
  );
}
