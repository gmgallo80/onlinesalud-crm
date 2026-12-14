import { ACTION_LABELS, TRIGGER_LABELS, parseAction, parseTrigger } from "./types";

type Names = {
  stage: (code: string) => string;
  tag: (id: string) => string;
  emailTemplate: (id: string) => string;
  waTemplate: (key: string) => string;
};

/** "Cuando pasa a Cotizado → crear tarea «Seguimiento» (48 h)". */
export function describeRule(triggerType: string, triggerConfig: Record<string, unknown>, actionType: string, actionConfig: Record<string, unknown>, n: Names): string {
  let when = "";
  let then = "";
  try {
    const t = parseTrigger(triggerType, triggerConfig);
    when =
      t.type === "LEAD_CREATED" ? `Cuando entra una oportunidad${t.source ? ` de ${t.source}` : ""}`
      : t.type === "STAGE_ENTERED" ? `Cuando pasa a ${n.stage(t.stage)}`
      : t.type === "TAG_ADDED" ? `Cuando se agrega la etiqueta ${n.tag(t.tagId)}`
      : `Cuando lleva ${t.days} días sin movimiento en ${n.stage(t.stage)}`;
    if (t.type !== "TAG_ADDED" && t.withTag) when += ` y el contacto tiene la etiqueta ${n.tag(t.withTag)}`;
  } catch {
    when = TRIGGER_LABELS[triggerType as keyof typeof TRIGGER_LABELS] ?? "Disparador inválido";
  }
  try {
    const a = parseAction(actionType, actionConfig);
    then =
      a.type === "CREATE_TASK" ? `crear tarea «${a.title}» (vence en ${a.dueInHours} h)`
      : a.type === "ADD_TAG" ? `agregar la etiqueta ${n.tag(a.tagId)}`
      : a.type === "REMOVE_TAG" ? `quitar la etiqueta ${n.tag(a.tagId)}`
      : a.type === "SEND_EMAIL" ? `enviar el email «${n.emailTemplate(a.templateId)}»`
      : `enviar la plantilla de WhatsApp «${n.waTemplate(a.templateKey)}»`;
  } catch {
    then = ACTION_LABELS[actionType as keyof typeof ACTION_LABELS] ?? "acción inválida";
  }
  return `${when} → ${then}`;
}
