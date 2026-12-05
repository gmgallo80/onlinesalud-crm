import { describe, expect, it } from "vitest";

import { commissionAmount, discountedFee, parsePercentInput, parsePeriod, resolveCommissionPct, sum } from "../calc";

describe("sales calc", () => {
  it("applies the discount to the base fee", () => {
    expect(discountedFee("372072", "45")).toBe("204639.60");
    expect(discountedFee("1000", null)).toBe("1000.00");
    expect(discountedFee(null, "10")).toBeNull();
  });

  it("computes the commission from the commissionable amount", () => {
    expect(commissionAmount("200000", "10")).toBe("20000.00");
    expect(commissionAmount("200000", null)).toBeNull();
    expect(commissionAmount(null, "10")).toBeNull();
  });

  it("seller % overrides the organization default", () => {
    expect(resolveCommissionPct("12.5", "10")).toBe("12.5");
    expect(resolveCommissionPct(null, "10")).toBe("10");
    expect(resolveCommissionPct(null, null)).toBeNull();
  });

  it("parses percentages and periods", () => {
    expect(parsePercentInput("45,5%")).toBe("45.5");
    expect(parsePercentInput("120")).toBeNull();
    expect(parsePercentInput("")).toBeNull();
    expect(parsePeriod("2026-12")).toBe("2026-12");
    expect(parsePeriod("2026-13")).toBeNull();
  });

  it("sums numeric strings ignoring blanks", () => {
    expect(sum(["10.5", null, "", 4])).toBe(14.5);
  });
});
