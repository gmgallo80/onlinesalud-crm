/**
 * Deterministic qualification field extraction from free text.
 * No LLM — shared by simulator and processInboundForAI.
 */

import type { CommercialExtraction } from "./extraction";
import {
  normalizeTimeframe,
  parseAges,
  parseGroupSize,
  parseIncomeType,
  parseProviderInterest,
  parseShortAnswer,
  type AwaitingField,
} from "./awaiting-field";

/** Explicit client correction → high confidence. */
export function isExplicitCorrection(text: string): boolean {
  return /perd[oó]n|corrijo|en realidad|me\s+equivoc|no,\s+(son|tengo|tiene)/i.test(text);
}

const ZONES = [
  "caba", "capital federal", "capital", "palermo", "belgrano", "caballito", "flores", "recoleta", "almagro",
  "villa urquiza", "núñez", "nuñez", "nunez", "devoto", "san isidro", "vicente lópez", "vicente lopez", "tigre",
  "pilar", "quilmes", "lanús", "lanus", "lomas de zamora", "morón", "moron", "ramos mejía", "ramos mejia",
  "la plata", "zona norte", "zona sur", "zona oeste", "gba", "rosario", "córdoba", "cordoba", "mar del plata",
];

function titleCase(s: string): string {
  return s.replace(/(^|\s)(\p{L})/gu, (_m, sp: string, c: string) => sp + c.toUpperCase());
}

const ZONE_DISPLAY: Record<string, string> = {
  caba: "CABA",
  capital: "CABA",
  "capital federal": "CABA",
  gba: "GBA",
};

// Longest first so "villa urquiza" wins over shorter names; whole words only
// ("caba" must not match "caballito").
const ZONE_PATTERNS = [...ZONES]
  .sort((a, b) => b.length - a.length)
  .map((z) => ({ z, re: new RegExp(`(^|[^\\p{L}])${z}(?=$|[^\\p{L}])`, "u") }));

export function findZone(lower: string): string | null {
  for (const { z, re } of ZONE_PATTERNS) {
    if (re.test(lower)) return ZONE_DISPLAY[z] ?? titleCase(z);
  }
  return null;
}

/**
 * Opportunistic multi-field parse from a single inbound message.
 */
export function extractQualificationHints(
  text: string,
  awaitingField?: string | null
): CommercialExtraction {
  const t = text.trim();
  const lower = t.toLowerCase();
  const explicit = isExplicitCorrection(t);
  const info: CommercialExtraction = { confidence: explicit ? 0.95 : 0.75 };

  // Ages only when the message talks about people/ages (avoid prices like "50 mil").
  if (/a[nñ]os|edad|tengo\s+\d|tiene\s+\d|somos|mi\s+(esposa|esposo|pareja|hij)|hij[oa]s?|titular|beb[eé]/i.test(lower)) {
    const ages = parseAges(lower.replace(/\$\s*[\d.]+|\d+\s*mil/g, " "));
    if (ages.length) info.ages = ages;
  }
  const size = parseGroupSize(lower);
  if (size != null) info.groupSize = size;
  else if (info.ages?.length) info.groupSize = info.ages.length;

  const income = parseIncomeType(lower);
  if (income) info.incomeType = income;

  const provider = parseProviderInterest(t);
  if (provider && provider !== "Sin preferencia") info.providerInterest = provider;

  const zone = findZone(lower);
  if (zone) info.zone = zone;

  const timeframe = normalizeTimeframe(lower);
  if (timeframe) info.timeframe = timeframe;

  // The awaited slot's short answer is authoritative for that slot.
  if (awaitingField) {
    const short = parseShortAnswer(awaitingField as AwaitingField, t);
    if (short.matched) {
      (info as Record<string, unknown>)[short.field] = short.value;
      if (short.field === "ages" && Array.isArray(short.value) && info.groupSize == null) {
        info.groupSize = short.value.length;
      }
      info.confidence = Math.max(info.confidence, explicit ? 0.95 : 0.88);
    }
  }

  return info;
}
