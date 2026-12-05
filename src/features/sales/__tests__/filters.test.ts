import { describe, expect, it } from "vitest";

import { parseSalesFilters, presetRange } from "../filters";

const now = new Date("2026-12-05T15:00:00Z");

describe("sales filters", () => {
  it("builds preset ranges in Buenos Aires time", () => {
    expect(presetRange("month", now)).toEqual({ from: "2026-12-01", to: "2026-12-05" });
    expect(presetRange("3m", now)).toEqual({ from: "2026-10-01", to: "2026-12-05" });
    expect(presetRange("12m", now)).toEqual({ from: "2026-01-01", to: "2026-12-05" });
    expect(presetRange("all", now)).toEqual({ from: null, to: null });
  });

  it("defaults to everything except cancelled sales", () => {
    const f = parseSalesFilters({}, now);
    expect(f.preset).toBe("all");
    expect(f.status).toBeNull();
    expect(f.dateField).toBe("closed");
  });

  it("reads explicit filters and ignores junk", () => {
    const f = parseSalesFilters({ estado: "ACTIVE", cobro: "PAID", periodo: "2026-11", fecha: "month", por: "creada", situacion: "MONOTRIBUTO" }, now);
    expect(f).toMatchObject({ status: "ACTIVE", commissionStatus: "PAID", period: "2026-11", preset: "month", from: "2026-12-01", dateField: "created", incomeType: "MONOTRIBUTO" });
    const g = parseSalesFilters({ estado: "X", cobro: "Y", periodo: "2026-99", desde: "ayer" }, now);
    expect(g).toMatchObject({ status: null, commissionStatus: null, period: null, from: null, preset: "all" });
  });

  it("custom range when dates are given", () => {
    const f = parseSalesFilters({ desde: "2026-06-01", hasta: "2026-06-30" }, now);
    expect(f).toMatchObject({ preset: "custom", from: "2026-06-01", to: "2026-06-30" });
  });
});
