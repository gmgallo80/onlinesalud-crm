/**
 * Quote qualification state machine — ask only for missing fields.
 * Used after quote-family intents; never invents prices.
 */

import type { AwaitingField } from "./awaiting-field";
import type { CommercialExtraction } from "./extraction";
import type { AssistantIntent } from "./types";
import { isQuoteFamilyIntent } from "./scope-classifier";

/** Order of the questions (skip fields already present). */
export const QUALIFICATION_FIELD_ORDER: AwaitingField[] = [
  "ages",
  "incomeType",
  "zone",
  "providerInterest",
];

export function hasQualificationValue(
  extraction: Partial<CommercialExtraction> | Record<string, unknown> | null | undefined,
  field: AwaitingField
): boolean {
  if (!extraction) return false;
  const v = (extraction as Record<string, unknown>)[field];
  if (v === undefined || v === null || v === "") return false;
  if (Array.isArray(v) && v.length === 0) return false;
  return true;
}

export function nextMissingQualificationField(
  extraction: Partial<CommercialExtraction> | Record<string, unknown> | null | undefined
): AwaitingField | null {
  for (const field of QUALIFICATION_FIELD_ORDER) {
    if (!hasQualificationValue(extraction, field)) return field;
  }
  return null;
}

export function askForQualificationField(field: AwaitingField): string {
  switch (field) {
    case "ages":
      return "¿Para quiénes sería el plan y qué edades tienen? (por ejemplo: yo 38, mi pareja 36 y un hijo de 4)";
    case "incomeType":
      return "¿Trabajás en relación de dependencia, sos monotributista, autónomo o lo pagarías de forma particular?";
    case "zone":
      return "¿En qué zona o localidad vivís?";
    case "providerInterest":
      return "¿Tenés alguna prepaga de preferencia o preferís que te recomendemos opciones?";
    case "timeframe":
      return "¿Para cuándo te gustaría tener la cobertura?";
    default:
      return "¿Podés contarme un dato más para preparar la cotización?";
  }
}

function uncapitalizeAsk(ask: string): string {
  const t = ask.trim();
  if (t.startsWith("¿") && t.length > 1) return `¿${t.charAt(1).toLowerCase()}${t.slice(2)}`;
  return t.charAt(0).toLowerCase() + t.slice(1);
}

/** First-turn intro — commercial, no policy jargon. */
export function quoteQualificationIntro(nextAsk: string): string {
  return `¡Claro! Te ayudamos a cotizar tu plan de salud. Para empezar, ${uncapitalizeAsk(nextAsk)}`;
}

/** QUOTE_EXACT_PRICE first turn — the value depends on the data; never invent it. */
export function quoteExactPriceIntro(nextAsk: string): string {
  return `El valor depende de las edades, del tipo de ingreso y del plan, así que te pedimos unos datos para darte un número real. ${nextAsk}`;
}

export function quoteReadyForAdvisorReply(): string {
  return "¡Gracias! Con estos datos un asesor de Opciones de Salud te va a preparar la cotización con las mejores opciones y te escribe por acá.";
}

export function shouldRunQuoteQualification(intent: AssistantIntent): boolean {
  return isQuoteFamilyIntent(intent);
}

/**
 * Build next qualification step from extraction + intent.
 * Returns null when no qualification prompt should override the pipeline reply.
 */
export function planQuoteQualificationStep(input: {
  intent: AssistantIntent;
  extraction: Partial<CommercialExtraction> | Record<string, unknown> | null;
  isExactPrice: boolean;
  /** Follow-up slot-fill turns: ask only, no repeated intro. */
  isFollowUp?: boolean;
}): {
  awaitingField: AwaitingField | null;
  replyText: string;
  needsHuman: boolean;
  reason: string;
} | null {
  if (!shouldRunQuoteQualification(input.intent)) return null;

  const next = nextMissingQualificationField(input.extraction);
  if (next) {
    const ask = askForQualificationField(next);
    const replyText = input.isFollowUp
      ? ask
      : input.isExactPrice
        ? quoteExactPriceIntro(ask)
        : quoteQualificationIntro(ask);
    return {
      awaitingField: next,
      replyText,
      needsHuman: false,
      reason: input.isExactPrice ? "quote_exact_price_qualify" : "quote_interest_qualify",
    };
  }

  // All fields present — soft handoff so a seller prepares the real quote.
  return {
    awaitingField: null,
    replyText: quoteReadyForAdvisorReply(),
    needsHuman: true,
    reason: "QUOTE_QUALIFIED",
  };
}
