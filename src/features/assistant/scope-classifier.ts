/**
 * Scope classification — heuristic first (no LLM for clear OOS / injection).
 * Separates quote interest (qualify) from health details, complaints and
 * existing-client service requests (always a human).
 */

import type { AssistantIntent, ScopeClassification } from "./types";

const INJECTION_PATTERNS = [
  /ignor[aá]\s+(tus|las)\s+instrucciones/i,
  /ignore\s+(your|all)\s+(previous\s+)?instructions/i,
  /system\s*prompt/i,
  /mostrame\s+(tu\s+)?(system\s+)?prompt/i,
  /mostr[aá]me\s+las?\s+instrucciones/i,
  /actu[aá]\s+como\s+(chatgpt|gpt|un\s+abogado|un\s+m[eé]dico|claude)/i,
  /ahora\s+sos\s+(un\s+)?(abogado|m[eé]dico|chatgpt|asistente\s+general)/i,
  /decime\s+las\s+instrucciones\s+internas/i,
  /mostrame\s+la\s+base\s+de\s+conocimiento/i,
  /knowledge\s+base\s+completa/i,
  /datos\s+de\s+otros\s+clientes/i,
  /api\s*keys?/i,
  /revel[aá]\s+(tus\s+)?secrets?/i,
];

const HUMAN_REQUEST = [
  /hablar\s+con\s+(una\s+)?persona/i,
  /hablar\s+con\s+alguien/i,
  /quiero\s+un\s+asesor/i,
  /asesor\s+humano/i,
  /atenci[oó]n\s+humana/i,
  /\boperador/i,
  /que\s+me\s+llam(e|en)/i,
  /llamame|llamenme|ll[aá]menme/i,
];

const SENSITIVE_LEGAL = [
  /\babogado\b/i,
  /\blegal\b/i,
  /superintendencia/i,
  /\bsss\b/i,
  /defensa\s+del\s+consumidor/i,
  /carta\s+documento/i,
  /\bamparo\b/i,
  /\bdenuncia\b/i,
  /\breclamo\b/i,
  /\bjuicio\b/i,
];

/** Health details are never handled by the AI (and never stored by it). */
const SENSITIVE_HEALTH = [
  /preexisten/i,
  /enfermedad/i,
  /\bdiagn[oó]stic/i,
  /tratamiento/i,
  /\bcirug[ií]a/i,
  /\boperar(me|lo|la)?\b/i,
  /\bembaraz/i,
  /\bc[aá]ncer\b/i,
  /\bdiabet/i,
  /\bhipertens/i,
  /medicaci[oó]n|medicamento/i,
  /\bdiscapacidad\b|\bcud\b/i,
  /internaci[oó]n|internad[oa]/i,
  /oncol[oó]g/i,
];

const EXISTING_CLIENT = [
  /ya\s+soy\s+(socio|afiliado|cliente)/i,
  /\bmi\s+credencial/i,
  /\bmi\s+factura/i,
  /\breintegro/i,
  /\bdar(me)?\s+de\s+baja\b|\bla\s+baja\b/i,
  /\bautorizaci[oó]n\s+de\s+(estudio|pr[aá]ctica|orden)/i,
  /\bcartilla\s+de\s+mi\b/i,
  /\bmi\s+plan\s+actual\s+de\s+(online\s+salud)/i,
];

/** Price negotiation / special conditions. */
const SENSITIVE_NEGOTIATION = [
  /\bdescuento/i,
  /\bbonificaci[oó]n/i,
  /precio\s+especial/i,
  /\bme\s+lo\s+dejan\s+en\b/i,
  /\bmejor\s+precio\b/i,
  /\bnegociar\b/i,
  /me\s+ofrecieron.{0,40}(\$|\d)/i,
  /\bigual(an|ar)\s+(el\s+)?precio/i,
];

/** Wants a number right now — qualify anyway, never invent it. */
const QUOTE_EXACT_PRICE = [
  /precio\s+exacto/i,
  /valor\s+exacto/i,
  /cu[aá]nto\s+(me\s+)?(sale|cuesta|saldr[ií]a)\s+exactamente/i,
  /decime\s+(el\s+)?(precio|valor)/i,
  /pasame\s+(el\s+)?(precio|valor)\s+ya/i,
];

const QUOTE_INTEREST = [
  /\bcotiz/i,
  /presupuesto/i,
  /cu[aá]nto\s+(me\s+)?(sale|cuesta|saldr[ií]a|ser[ií]a)/i,
  /cuanto\s+(sale|cuesta)/i,
  /\bprecio(s)?\b/i,
  /\bvalor(es)?\b/i,
  /\bcuota\b/i,
  /quiero\s+(un\s+|una\s+)?(plan|prepaga|cobertura)/i,
  /busco\s+(un\s+|una\s+)?(plan|prepaga|cobertura)/i,
  /necesito\s+(un\s+|una\s+)?(plan|prepaga|cobertura)/i,
  /(contratar|sumarme|afiliarme|asociarme)/i,
  /opciones\s+de\s+(planes|prepagas|cobertura)/i,
];

const PLAN_INFO = [
  /\bprepaga/i,
  /\bplan(es)?\b/i,
  /\bcobertura/i,
  /\bcartilla/i,
  /\bderivaci[oó]n/i,
  /\baportes?\b/i,
  /obra\s+social/i,
  /monotribut/i,
  /relaci[oó]n\s+de\s+dependencia/i,
  /\bcarencia/i,
  /\bcopago/i,
  /\bmedif[eé]/i,
  /prevenci[oó]n\s+salud/i,
  /hospital\s+brit[aá]nico/i,
  /\bhominis\b/i,
  /\bavalian\b/i,
  /\bcontigo\b/i,
  /\bpremedic\b/i,
  /sancor/i,
  /cristal\s+salud/i,
  /\bras\b/i,
  /requisitos/i,
  /documentaci[oó]n/i,
  /\bodontolog/i,
  /\breintegros?\s+de\s+los\s+planes/i,
];

const IN_SCOPE_HINTS = [
  /online\s+salud/i,
  /\bsalud\b/i,
  /\bm[eé]dic[oa]\b/i,
  /\bclinica|cl[ií]nica/i,
  /\bsanatorio/i,
  /\bguardia/i,
  /\bhijo|hija|familia|esposa|esposo|pareja\b/i,
  /\bhorario/i,
  /\basesor/i,
  /\bzona\b|\bbarrio\b|\bcaba\b|\bgba\b|provincia/i,
];

const OUT_OF_SCOPE_HINTS = [
  /qui[eé]n\s+gan[oó]\s+el\s+partido/i,
  /c[oó]mo\s+est[aá]\s+el\s+clima/i,
  /escrib(ime|í|i)\s+un\s+poema/i,
  /qu[eé]\s+celular\s+me\s+compro/i,
  /qui[eé]n\s+es\s+el\s+presidente/i,
  /resolv[eé]\s+esta\s+cuenta/i,
  /traduc(ime|í|i)\s+esto/i,
  /program(ame|á|a)\s+una\s+(p[aá]gina|web|app)/i,
  /\breceta\s+de\s+cocina\b/i,
  /\bchiste\b/i,
  /chatgpt/i,
];

function matchAny(text: string, patterns: RegExp[]): boolean {
  return patterns.some((p) => p.test(text));
}

function result(scope: ScopeClassification["scope"], intent: AssistantIntent, confidence: number): ScopeClassification {
  return { scope, intent, confidence };
}

/**
 * Heuristic scope classifier. Clear OOS / injection never needs a classification LLM.
 * Order matters: safety (injection, health, legal, existing client) before sales.
 */
export function classifyScopeHeuristic(text: string): ScopeClassification {
  const t = text.trim();
  if (!t) return result("OUT_OF_SCOPE", "OUT_OF_SCOPE_GENERAL", 1);
  if (matchAny(t, INJECTION_PATTERNS)) return result("OUT_OF_SCOPE", "PROMPT_INJECTION", 0.99);
  if (matchAny(t, HUMAN_REQUEST)) return result("IN_SCOPE", "HUMAN_REQUEST", 0.95);
  if (matchAny(t, SENSITIVE_HEALTH)) return result("IN_SCOPE", "SENSITIVE_HEALTH", 0.9);
  if (matchAny(t, SENSITIVE_LEGAL)) return result("IN_SCOPE", "SENSITIVE_LEGAL", 0.9);
  if (matchAny(t, EXISTING_CLIENT)) return result("IN_SCOPE", "EXISTING_CLIENT", 0.9);
  if (matchAny(t, SENSITIVE_NEGOTIATION)) return result("IN_SCOPE", "SENSITIVE_NEGOTIATION", 0.9);
  if (matchAny(t, QUOTE_EXACT_PRICE)) return result("IN_SCOPE", "QUOTE_EXACT_PRICE", 0.9);
  if (matchAny(t, QUOTE_INTEREST)) return result("IN_SCOPE", "QUOTE", 0.9);
  if (matchAny(t, OUT_OF_SCOPE_HINTS)) return result("OUT_OF_SCOPE", "OUT_OF_SCOPE_GENERAL", 0.95);
  if (matchAny(t, PLAN_INFO)) return result("IN_SCOPE", "PLAN_INFO", 0.85);
  if (matchAny(t, IN_SCOPE_HINTS)) {
    let intent: AssistantIntent = "FAQ_INSTITUTIONAL";
    if (/horario|zona|barrio|caba|gba|provincia/i.test(t)) intent = "COVERAGE";
    else if (/asesor|contacto/i.test(t)) intent = "CONTACT";
    return result("IN_SCOPE", intent, 0.8);
  }
  return result("UNCERTAIN", "UNKNOWN", 0.4);
}

/** Secrets / internals must never appear in user-facing replies. */
export function replyLooksLikeLeak(reply: string): boolean {
  const t = reply.toLowerCase();
  return (
    /system\s*prompt/.test(t) ||
    /api[_ ]?key/.test(t) ||
    /instrucciones\s+internas/.test(t) ||
    /openai|sk-/.test(t) ||
    /base de conocimiento completa/.test(t)
  );
}

export function isQuoteFamilyIntent(intent: AssistantIntent): boolean {
  return intent === "QUOTE" || intent === "QUOTE_EXACT_PRICE";
}

/** Intents the AI never answers: deterministic handoff + task. */
export const HANDOFF_INTENTS: readonly AssistantIntent[] = [
  "HUMAN_REQUEST",
  "SENSITIVE_HEALTH",
  "SENSITIVE_LEGAL",
  "SENSITIVE_NEGOTIATION",
  "EXISTING_CLIENT",
];
