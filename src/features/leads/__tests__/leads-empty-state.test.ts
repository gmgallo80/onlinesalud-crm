import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { LeadsEmptyState, LEADS_NO_MATCH_MESSAGE } from "@/features/leads/leads-empty-state";
import { hasActiveLeadsFilters } from "@/services/leads-list";

describe("hasActiveLeadsFilters", () => {
  it("treats missing, blank and 'all' values as no filter", () => {
    expect(hasActiveLeadsFilters(undefined, "ADMIN")).toBe(false);
    expect(hasActiveLeadsFilters({}, "ADMIN")).toBe(false);
    expect(
      hasActiveLeadsFilters(
        { estado: "all", prepaga: "all", fuente: "  ", responsable: "all" },
        "ADMIN"
      )
    ).toBe(false);
  });

  it("ignores values the query ignores", () => {
    expect(hasActiveLeadsFilters({ estado: "CAPTURED", prepaga: "swiss" }, "ADMIN")).toBe(false);
  });

  it.each([
    [{ estado: "NEW" }],
    [{ estado: "WON" }],
    [{ prepaga: "7c9e6679-7425-40de-944b-e07fc1f90ae7" }],
    [{ fuente: "meta" }],
    [{ responsable: "unassigned" }],
  ])("detects %j for managers", (filters) => {
    expect(hasActiveLeadsFilters(filters, "CONTACT_MANAGER")).toBe(true);
  });

  it("ignores the assignee filter for AGENT, like the query does", () => {
    expect(hasActiveLeadsFilters({ responsable: "unassigned" }, "AGENT")).toBe(false);
    expect(hasActiveLeadsFilters({ prepaga: "7c9e6679-7425-40de-944b-e07fc1f90ae7" }, "AGENT")).toBe(true);
  });
});

describe("LeadsEmptyState", () => {
  const html = (props: Parameters<typeof LeadsEmptyState>[0]) =>
    renderToStaticMarkup(createElement(LeadsEmptyState, props));

  it("with filters: no-match message and a clear-filters link", () => {
    const out = html({ filtersActive: true, agent: false, dbConfigured: true });
    expect(LEADS_NO_MATCH_MESSAGE).toBe(
      "No hay oportunidades que coincidan con los filtros seleccionados."
    );
    expect(out).toContain(LEADS_NO_MATCH_MESSAGE);
    expect(out).toContain("Limpiar filtros");
    expect(out).toContain('href="/admin/leads"');
  });

  it("never mentions the valuation form", () => {
    for (const filtersActive of [true, false]) {
      for (const agent of [true, false]) {
        expect(html({ filtersActive, agent, dbConfigured: true })).not.toMatch(/tasaci/i);
      }
    }
  });

  it("without filters: no clear link, role-aware copy", () => {
    const manager = html({ filtersActive: false, agent: false, dbConfigured: true });
    expect(manager).toContain("Todavía no hay oportunidades registradas.");
    expect(manager).not.toContain("Limpiar filtros");
    expect(html({ filtersActive: false, agent: true, dbConfigured: true })).toContain(
      "Todavía no tenés oportunidades asignadas."
    );
  });
});
