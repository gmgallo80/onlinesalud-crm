import { describe, expect, it } from "vitest";
import { formatMoneyArs, parseMoneyInput } from "../money";

describe("parseMoneyInput", () => {
  it("parses Argentine formats", () => {
    expect(parseMoneyInput("125000")).toBe("125000");
    expect(parseMoneyInput("125.000")).toBe("125000");
    expect(parseMoneyInput("$ 1.250.000")).toBe("1250000");
    expect(parseMoneyInput("125.000,50")).toBe("125000.5");
    expect(parseMoneyInput("99.5")).toBe("99.5");
  });
  it("rejects empty and invalid", () => {
    expect(parseMoneyInput("")).toBeNull();
    expect(parseMoneyInput(null)).toBeNull();
    expect(parseMoneyInput("abc")).toBeNull();
    expect(parseMoneyInput("-5")).toBeNull();
  });
});

describe("formatMoneyArs", () => {
  it("formats and tolerates bad input", () => {
    expect(formatMoneyArs("125000")).toMatch(/125\.000/);
    expect(formatMoneyArs(null)).toBe("");
    expect(formatMoneyArs("x")).toBe("");
  });
});
