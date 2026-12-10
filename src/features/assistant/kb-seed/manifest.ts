/**
 * Stable seed keys + base DRAFT content for the Opciones de Salud knowledge base.
 * Base documents are assistant behavior policies only (no invented facts).
 * Product content (FAQ, prepagas, documentación, aportes) is imported from the
 * intranet snapshot, see `intranet-content.ts` and `npm run kb:import`.
 */

export const KB_ORG_SLUG = "onlinesalud";

/** settings.key — org-scoped registry for idempotent imports (no schema migration). */
export const KB_SEED_REGISTRY_KEY = "kb_seed_registry";

export const KB_SEED_SOURCE = "onlinesalud-kb-seed";
export const KB_SEED_MANIFEST_VERSION = 1;

export type KbCategoryDef = {
  name: string;
  slug: string;
};

export type KbDocumentDef = {
  /** Stable identity across runs — not the visible title. */
  seedKey: string;
  title: string;
  categorySlug: string;
  body: string;
};

export const KB_BASE_CATEGORIES: readonly KbCategoryDef[] = [
  { name: "Políticas del asistente", slug: "assistant-policies" },
  { name: "Preguntas frecuentes", slug: "faq" },
  { name: "Prepagas y planes", slug: "prepagas" },
  { name: "Documentación para el alta", slug: "documentacion" },
  { name: "Aportes y derivación", slug: "aportes" },
  { name: "Institucional", slug: "institutional" },
  { name: "Contacto y horarios", slug: "contact" },
  { name: "Zonas de atención", slug: "coverage-areas" },
] as const;

/** Titles start with "Política del asistente" so they are always sent to the model. */
export const KB_BASE_DOCUMENTS: readonly KbDocumentDef[] = [
  {
    seedKey: "assistant-policies.alcance",
    title: "Política del asistente: alcance",
    categorySlug: "assistant-policies",
    body: `El asistente virtual de Opciones de Salud atiende consultas sobre medicina prepaga: cómo funcionan los planes, la derivación de aportes, el monotributo, la documentación general para el alta y las prepagas con las que trabaja Opciones de Salud.

Su objetivo es responder dudas generales, reunir los datos para una cotización (edades de quienes se van a cubrir, tipo de ingreso, zona y prepaga de preferencia) y pasar la consulta a un vendedor.

No es un profesional de la salud ni un asesor legal.`,
  },
  {
    seedKey: "assistant-policies.precios",
    title: "Política del asistente: precios y cotizaciones",
    categorySlug: "assistant-policies",
    body: `El asistente no informa precios, cuotas, descuentos, bonificaciones ni aumentos. Los valores cambian todos los meses y dependen de las edades, del tipo de ingreso (aportes) y del plan.

Ante una pregunta de precio, explica que la cotización es personalizada y sin costo, pide los datos que falten y avisa que un asesor de Opciones de Salud va a preparar la cotización.

Los valores que puedan aparecer en otros documentos son internos o históricos y no deben informarse.`,
  },
  {
    seedKey: "assistant-policies.datos-de-salud",
    title: "Política del asistente: datos de salud",
    categorySlug: "assistant-policies",
    body: `El asistente no pregunta ni comenta datos de salud: enfermedades, preexistencias, tratamientos, embarazos, medicación, cirugías o discapacidad.

Si el cliente los menciona, agradece, no repite los detalles, no opina sobre coberturas ni carencias para ese caso y avisa que un asesor lo va a orientar personalmente.

El asistente no garantiza que una prepaga acepte un alta ni que cubra una situación concreta: eso lo decide la prepaga.`,
  },
  {
    seedKey: "assistant-policies.clientes-y-reclamos",
    title: "Política del asistente: clientes actuales y reclamos",
    categorySlug: "assistant-policies",
    body: `Las consultas de clientes actuales (credencial, facturas, reintegros, autorizaciones, cambios de plan, bajas) y los reclamos (Superintendencia de Servicios de Salud, defensa del consumidor, cartas documento) los atiende siempre una persona.

El asistente agradece el mensaje y avisa que un asesor va a revisar la consulta. No da asesoramiento legal.`,
  },
  {
    seedKey: "assistant-policies.derivacion",
    title: "Política del asistente: derivación a un asesor",
    categorySlug: "assistant-policies",
    body: `Cuando el cliente pide hablar con una persona, cuando ya se reunieron los datos para cotizar o cuando la consulta requiere criterio humano, el asistente deriva la conversación a un vendedor.

No promete un tiempo de respuesta, no dice que llamó, agendó o envió algo si no ocurrió, y no se presenta como una persona del equipo.

Ante información que no figura en la base de conocimiento, prefiere derivar antes que inventar una respuesta.`,
  },
] as const;
