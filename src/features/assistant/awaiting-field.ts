/**
 * Deterministic conversation state — short answers without LLM.
 * Fields of a health-plan quote: ages of the people to cover, income type,
 * zone and provider of interest.
 */

import type { IncomeType } from "@/types";

export type AwaitingField = "ages" | "incomeType" | "zone" | "providerInterest" | "timeframe";

export type ShortAnswerParse =
  | { matched: true; field: AwaitingField; value: unknown }
  | { matched: false };

const WORD_NUMBERS: Record<string, number> = {
  un: 1, uno: 1, una: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6, siete: 7, ocho: 8, nueve: 9, diez: 10,
};

/** Every integer 0..110 in the text that looks like an age. */
export function parseAges(text: string): number[] {
  const out: number[] = [];
  const cleaned = text.toLowerCase().replace(/\b(19|20)\d{2}\b/g, " "); // years are not ages
  for (const m of cleaned.matchAll(/\b(\d{1,3})\s*(a[nñ]os|a)?\b/g)) {
    const n = Number(m[1]);
    if (Number.isInteger(n) && n >= 0 && n <= 110) out.push(n);
  }
  // "un bebé de meses" → 0
  if (out.length === 0 && /\bbeb[eé]\b|\bmeses\b/.test(cleaned)) out.push(0);
  return out.slice(0, 12);
}

/** Size of the group when stated with words ("somos cuatro", "para mí y mi esposa"). */
export function parseGroupSize(text: string): number | null {
  const lower = text.toLowerCase();
  const somos = lower.match(/somos\s+(\d+|un|uno|una|dos|tres|cuatro|cinco|seis|siete|ocho)/);
  if (somos) return WORD_NUMBERS[somos[1]!] ?? Number(somos[1]);
  if (/\b(solo\s+para\s+m[ií]|para\s+m[ií]\s+solo|individual|solo\s+yo)\b/.test(lower)) return 1;
  return null;
}

export function parseIncomeType(text: string): IncomeType | null {
  const t = text.toLowerCase();
  if (/monotribut/.test(t)) return "MONOTRIBUTO";
  if (/relaci[oó]n\s+de\s+dependencia|en\s+blanco|recibo\s+de\s+sueldo|empleado|derivaci[oó]n|derivar\s+(mis\s+)?aportes/.test(t)) return "RELACION_DEPENDENCIA";
  if (/servicio\s+dom[eé]stico|casas\s+particulares|empleada\s+dom[eé]stica/.test(t)) return "SERVICIO_DOMESTICO";
  if (/\baut[oó]nom[oa]\b/.test(t)) return "AUTONOMO";
  if (/particular|voluntari|sin\s+aportes|por\s+mi\s+cuenta|pagarlo\s+yo|jubilad/.test(t)) return "PARTICULAR";
  return null;
}

const PROVIDERS: [RegExp, string][] = [
  [/medif[eé]/i, "Medifé"],
  [/prevenci[oó]n(\s+salud)?/i, "Prevención Salud"],
  [/(hospital\s+)?brit[aá]nico/i, "Hospital Británico"],
  [/hominis/i, "Hominis"],
  [/avalian/i, "Avalian"],
  [/\bcontigo\b/i, "Contigo"],
  [/premedic/i, "Premedic"],
  [/sancor/i, "SanCor Salud"],
  [/cristal(\s+salud)?/i, "Cristal Salud"],
  [/\bras\b/i, "RAS"],
];

export function parseProviderInterest(text: string): string | null {
  for (const [re, name] of PROVIDERS) if (re.test(text)) return name;
  if (/ninguna|no\s+s[eé]|cualquiera|recomend|me\s+da\s+igual|la\s+que\s+(convenga|me\s+recomienden)|indistint/i.test(text)) {
    return "Sin preferencia";
  }
  return null;
}

export function normalizeTimeframe(text: string): string | null {
  const lower = text.toLowerCase();
  if (/inmediato|urgente|ahora|ya\b|este\s+mes|cuanto\s+antes/i.test(lower)) return "ASAP";
  if (/1\s*a\s*3|tres\s+meses|en\s+3\s+meses|pr[oó]ximo\s+mes/i.test(lower)) return "1_3_MONTHS";
  if (/no\s+tengo\s+apuro|evaluando|sin\s+apuro|averiguando/i.test(lower)) return "EVALUATING";
  return null;
}

export function parseShortAnswer(
  awaitingField: string | null | undefined,
  text: string
): ShortAnswerParse {
  if (!awaitingField) return { matched: false };
  const field = awaitingField as AwaitingField;
  const t = text.trim();
  if (!t) return { matched: false };

  switch (field) {
    case "ages": {
      const ages = parseAges(t);
      return ages.length ? { matched: true, field, value: ages } : { matched: false };
    }
    case "incomeType": {
      const v = parseIncomeType(t);
      return v ? { matched: true, field, value: v } : { matched: false };
    }
    case "providerInterest": {
      const v = parseProviderInterest(t);
      if (v) return { matched: true, field, value: v };
      return t.length >= 2 && t.length <= 60 ? { matched: true, field, value: t } : { matched: false };
    }
    case "zone":
      return t.length >= 2 && t.length <= 80 ? { matched: true, field, value: t } : { matched: false };
    case "timeframe": {
      const v = normalizeTimeframe(t);
      return v ? { matched: true, field, value: v } : { matched: false };
    }
    default:
      return { matched: false };
  }
}

/** True when a short answer can be applied without calling the LLM. */
export function canSkipLlmForAwaitingField(
  awaitingField: string | null | undefined,
  text: string
): boolean {
  return parseShortAnswer(awaitingField, text).matched;
}

/**
 * While a slot is awaited, always prefer deterministic qualification advance
 * (multi-field replies included) over LLM.
 */
export function shouldUseDeterministicQualification(
  awaitingField: string | null | undefined,
  intent?: string | null
): boolean {
  if (awaitingField) return true;
  return intent === "QUOTE" || intent === "QUOTE_EXACT_PRICE";
}
