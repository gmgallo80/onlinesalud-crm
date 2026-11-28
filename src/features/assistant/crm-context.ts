/**
 * Minimized CRM context for the assistant — never dump full DB rows.
 * Health data (preexistencias) is NEVER part of this context.
 */

export type AssistantCrmContext = {
  contact: { firstName?: string | null; lastName?: string | null };
  lead: {
    stage?: string | null;
    timeline?: string | null;
  };
  coverage: {
    /** "Titular 42 · Cónyuge 40 · 2 hijos (8, 5)" */
    family?: string | null;
    incomeType?: string | null;
    zone?: string | null;
    currentCoverage?: string | null;
    providerInterest?: string | null;
  };
  summary?: string | null;
  awaitingField?: string | null;
};

export function buildAssistantCrmContext(input: {
  contact?: { firstName?: string | null; lastName?: string | null } | null;
  lead?: { stage?: string | null; timeline?: string | null } | null;
  coverage?: {
    family?: string | null;
    incomeType?: string | null;
    zone?: string | null;
    currentCoverage?: string | null;
    providerInterest?: string | null;
  } | null;
  summary?: string | null;
  awaitingField?: string | null;
}): AssistantCrmContext {
  return {
    contact: {
      firstName: input.contact?.firstName ?? null,
      lastName: input.contact?.lastName ?? null,
    },
    lead: {
      stage: input.lead?.stage ?? null,
      timeline: input.lead?.timeline ?? null,
    },
    coverage: {
      family: input.coverage?.family ?? null,
      incomeType: input.coverage?.incomeType ?? null,
      zone: input.coverage?.zone ?? null,
      currentCoverage: input.coverage?.currentCoverage ?? null,
      providerInterest: input.coverage?.providerInterest ?? null,
    },
    summary: input.summary ? input.summary.slice(0, 800) : null,
    awaitingField: input.awaitingField ?? null,
  };
}

/** Serialize for prompts — omit empty keys to minimize tokens. */
export function serializeCrmContext(ctx: AssistantCrmContext): string {
  const compact: Record<string, unknown> = {};
  for (const [section, value] of Object.entries(ctx)) {
    if (value == null) continue;
    if (typeof value === "string") {
      if (value) compact[section] = value;
      continue;
    }
    const nested: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (v != null && v !== "") nested[k] = v;
    }
    if (Object.keys(nested).length) compact[section] = nested;
  }
  return JSON.stringify(compact);
}
