import type { CommercialClassification, LeadStage } from "@/types";

/**
 * A lead row is a commercial opportunity of a contact. These stages close it:
 * WON (alta aprobada) is the won terminal, LOST the lost terminal.
 */
export const TERMINAL_LEAD_STAGES: readonly LeadStage[] = ["WON", "LOST"];

export function isTerminalLeadStage(stage: LeadStage): boolean {
  return TERMINAL_LEAD_STAGES.includes(stage);
}

export type InboundLeadCandidate = {
  id: string;
  stage: LeadStage;
  commercialClassification: CommercialClassification;
  createdAt: Date;
};

/** Open = commercial (LEAD) and not in a terminal stage. */
export function isOpenOpportunity(
  lead: Pick<InboundLeadCandidate, "stage" | "commercialClassification">
): boolean {
  return (
    lead.commercialClassification === "LEAD" && !isTerminalLeadStage(lead.stage)
  );
}

/**
 * Lead an inbound WhatsApp message may attach to. Never NO_LEAD, LOST or
 * WON. Prefers the conversation's current lead when it is still open,
 * otherwise the most recent open one. `null` means "create a new opportunity".
 */
export function selectInboundLead(
  candidates: readonly InboundLeadCandidate[],
  preferredLeadId: string | null = null
): InboundLeadCandidate | null {
  const open = candidates.filter(isOpenOpportunity);
  if (open.length === 0) return null;
  const preferred = preferredLeadId
    ? open.find((l) => l.id === preferredLeadId)
    : undefined;
  if (preferred) return preferred;
  return [...open].sort(
    (a, b) => b.createdAt.getTime() - a.createdAt.getTime()
  )[0];
}
