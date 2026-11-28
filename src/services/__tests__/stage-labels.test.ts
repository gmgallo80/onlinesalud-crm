import { describe, expect, it } from "vitest";
import { mergeStageLabels } from "../stage-labels";

describe("mergeStageLabels", () => {
  it("uses defaults and applies valid overrides only", () => {
    const labels = mergeStageLabels({ QUOTED: "  Cotización enviada ", WON: "", FOO: "x", LOST: 3 });
    expect(labels.QUOTED).toBe("Cotización enviada");
    expect(labels.WON).toBe("Alta aprobada");
    expect(labels.LOST).toBe("Perdido");
    expect(Object.keys(labels)).toHaveLength(7);
  });
  it("tolerates bad stored values", () => {
    expect(mergeStageLabels(null).NEW).toBe("Nuevo");
    expect(mergeStageLabels("x").NEW).toBe("Nuevo");
  });
});
