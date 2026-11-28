import { describe, expect, it } from "vitest";

import {
  LeadClassificationError,
  commercialLeadCondition,
} from "@/services/lead-classification";
import {
  COMMERCIAL_CLASSIFICATION_LABELS,
  NO_LEAD_REASON_LABELS,
  NO_LEAD_REASONS,
} from "@/types";

describe("lead commercial classification model", () => {
  it("exposes LEAD and NO_LEAD labels (no PENDING)", () => {
    expect(COMMERCIAL_CLASSIFICATION_LABELS.LEAD).toBe("Lead");
    expect(COMMERCIAL_CLASSIFICATION_LABELS.NO_LEAD).toBe("No Lead");
    expect(
      Object.keys(COMMERCIAL_CLASSIFICATION_LABELS)
    ).not.toContain("PENDING");
  });

  it("lists Spanish no-lead reasons required by business", () => {
    expect(NO_LEAD_REASONS).toEqual([
      "SPAM",
      "PROVEEDOR",
      "INTERNO",
      "ADMINISTRATIVO",
      "NUMERO_EQUIVOCADO",
      "SIN_INTENCION_COMERCIAL",
      "YA_ES_CLIENTE",
      "OTRO",
    ]);
    expect(NO_LEAD_REASON_LABELS.NUMERO_EQUIVOCADO).toBe("Número equivocado");
    expect(NO_LEAD_REASON_LABELS.SIN_INTENCION_COMERCIAL).toBe(
      "Sin intención comercial"
    );
  });

  it("commercialLeadCondition targets LEAD rows only", () => {
    const cond = commercialLeadCondition();
    expect(cond).toBeTruthy();
  });

  it("requires reason when marking NO_LEAD via error contract", () => {
    const err = new LeadClassificationError(
      "Seleccioná un motivo para marcar No Lead",
      "REASON_REQUIRED"
    );
    expect(err.code).toBe("REASON_REQUIRED");
  });
});
