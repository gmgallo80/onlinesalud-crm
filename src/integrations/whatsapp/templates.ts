/**
 * WhatsApp Cloud API template catalog for Opciones de Salud CRM.
 *
 * Outside the 24h customer window WhatsApp only accepts approved templates.
 * Each template here must be created in Meta WhatsApp Manager with the SAME
 * name, language and NAMED body parameters, and is enabled in the CRM only
 * when its `..._APPROVED=true` variable is set. Until then the CRM never sends
 * it (it shows "plantilla no aprobada").
 *
 * Env overrides per template (KEY = PRIMER_CONTACTO | COTIZACION | DOCUMENTACION | SEGUIMIENTO):
 *   WHATSAPP_TPL_<KEY>_NAME       Meta template name (default below)
 *   WHATSAPP_TPL_<KEY>_LANGUAGE   Meta language code (default es_AR)
 *   WHATSAPP_TPL_<KEY>_APPROVED   "true" once Meta shows it APPROVED
 *
 * Suggested body texts to submit to Meta are in docs/WHATSAPP_TEMPLATES.md.
 */

export const WHATSAPP_TEMPLATE_KEYS = [
  "PRIMER_CONTACTO",
  "COTIZACION",
  "DOCUMENTACION",
  "SEGUIMIENTO",
] as const;

export type WhatsAppTemplateKey = (typeof WHATSAPP_TEMPLATE_KEYS)[number];

export type TemplateParam = "nombre" | "prepaga" | "plan" | "valor";

export type TemplateValues = Partial<Record<TemplateParam, string | null | undefined>>;

type TemplateDefinition = {
  label: string;
  defaultName: string;
  category: "UTILITY" | "MARKETING";
  params: readonly TemplateParam[];
  preview: (v: Record<TemplateParam, string>) => string;
};

const DEFINITIONS: Record<WhatsAppTemplateKey, TemplateDefinition> = {
  PRIMER_CONTACTO: {
    label: "Primer contacto",
    defaultName: "os_primer_contacto",
    category: "UTILITY",
    params: ["nombre"],
    preview: (v) =>
      `Hola, ${v.nombre}. Te escribimos de Opciones de Salud por tu consulta sobre planes de salud.\n\n¿Te parece si te pasamos opciones y valores por acá?`,
  },
  COTIZACION: {
    label: "Envío de cotización",
    defaultName: "os_envio_cotizacion",
    category: "UTILITY",
    params: ["nombre", "prepaga", "plan", "valor"],
    preview: (v) =>
      `Hola, ${v.nombre}. Te compartimos tu cotización de ${v.prepaga} plan ${v.plan}: ${v.valor} por mes.\n\nSi querés avanzar o tenés dudas, respondé este mensaje.`,
  },
  DOCUMENTACION: {
    label: "Pedido de documentación",
    defaultName: "os_pedido_documentacion",
    category: "UTILITY",
    params: ["nombre", "prepaga"],
    preview: (v) =>
      `Hola, ${v.nombre}. Para avanzar con el alta en ${v.prepaga} necesitamos tu documentación.\n\nRespondé este mensaje y te indicamos qué enviar.`,
  },
  SEGUIMIENTO: {
    label: "Seguimiento",
    defaultName: "os_seguimiento",
    category: "UTILITY",
    params: ["nombre"],
    preview: (v) =>
      `Hola, ${v.nombre}. ¿Pudiste ver las opciones de cobertura que te enviamos?\n\nQuedamos atentos para ayudarte a elegir.`,
  },
};

const FALLBACKS: Record<TemplateParam, string> = {
  nombre: "cliente",
  prepaga: "la prepaga",
  plan: "elegido",
  valor: "a confirmar",
};

export type ResolvedTemplate = {
  key: WhatsAppTemplateKey;
  label: string;
  name: string;
  languageCode: string;
  category: TemplateDefinition["category"];
  params: readonly TemplateParam[];
  approved: boolean;
};

type Env = Record<string, string | undefined>;

export function resolveTemplate(
  key: WhatsAppTemplateKey,
  env: Env = process.env
): ResolvedTemplate {
  const def = DEFINITIONS[key];
  return {
    key,
    label: def.label,
    name: env[`WHATSAPP_TPL_${key}_NAME`]?.trim() || def.defaultName,
    languageCode: env[`WHATSAPP_TPL_${key}_LANGUAGE`]?.trim() || "es_AR",
    category: def.category,
    params: def.params,
    approved: env[`WHATSAPP_TPL_${key}_APPROVED`] === "true",
  };
}

export function listTemplates(env: Env = process.env): ResolvedTemplate[] {
  return WHATSAPP_TEMPLATE_KEYS.map((key) => resolveTemplate(key, env));
}

export function isTemplateKey(value: unknown): value is WhatsAppTemplateKey {
  return typeof value === "string" && (WHATSAPP_TEMPLATE_KEYS as readonly string[]).includes(value);
}

/** Template whose Meta name is `name` (for retries of stored messages). */
export function templateByName(name: string, env: Env = process.env): ResolvedTemplate | null {
  return listTemplates(env).find((t) => t.name === name) ?? null;
}

function filled(key: WhatsAppTemplateKey, values: TemplateValues): Record<TemplateParam, string> {
  const out = { ...FALLBACKS };
  for (const p of DEFINITIONS[key].params) {
    const v = values[p]?.trim();
    if (v) out[p] = v.slice(0, 120);
  }
  return out;
}

/** Cloud API `template.components` with NAMED body parameters. */
export function buildTemplateComponents(
  key: WhatsAppTemplateKey,
  values: TemplateValues
): unknown[] {
  const v = filled(key, values);
  return [
    {
      type: "body",
      parameters: DEFINITIONS[key].params.map((p) => ({
        type: "text",
        parameter_name: p,
        text: v[p],
      })),
    },
  ];
}

/** What the CRM stores/shows as the message body (Meta renders the real one). */
export function previewTemplate(key: WhatsAppTemplateKey, values: TemplateValues): string {
  return DEFINITIONS[key].preview(filled(key, values));
}

export const TEMPLATE_NOT_APPROVED =
  "Esta plantilla de WhatsApp todavía no está aprobada por Meta (variable WHATSAPP_TPL_…_APPROVED). No se envió el mensaje.";
