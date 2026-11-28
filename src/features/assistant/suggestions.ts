/**
 * Suggestion decisions — Usar / Editar / Descartar + audit trail.
 */

export type SuggestionDecision = "USED" | "EDITED" | "DISCARDED";

export function applySuggestionDecision(input: {
  status: "PENDING" | "USED" | "EDITED" | "DISCARDED";
  decision: SuggestionDecision;
  suggestedBody: string;
  editedBody?: string;
}): {
  status: SuggestionDecision;
  finalBody: string | null;
  audit: { decision: SuggestionDecision; at: string };
} {
  if (input.status !== "PENDING") {
    throw new Error("Suggestion already decided");
  }
  if (input.decision === "USED") {
    return {
      status: "USED",
      finalBody: input.suggestedBody,
      audit: { decision: "USED", at: new Date().toISOString() },
    };
  }
  if (input.decision === "EDITED") {
    const body = (input.editedBody ?? "").trim();
    if (!body) throw new Error("Edited body required");
    return {
      status: "EDITED",
      finalBody: body,
      audit: { decision: "EDITED", at: new Date().toISOString() },
    };
  }
  return {
    status: "DISCARDED",
    finalBody: null,
    audit: { decision: "DISCARDED", at: new Date().toISOString() },
  };
}
