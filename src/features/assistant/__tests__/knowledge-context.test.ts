import { describe, expect, it } from "vitest";
import { buildKnowledgeContext } from "../knowledge-context";
import type { KnowledgeDocRow } from "../knowledge-retriever";

const doc: KnowledgeDocRow = {
  id: "a",
  organizationId: "one",
  title: "Derivación de aportes",
  body: "Los empleados en relación de dependencia pueden derivar sus aportes. No informar valores.",
  status: "ACTIVE",
  version: 4,
};

describe("authorized knowledge context", () => {
  it("keeps full docs and versions, excludes other organizations and inactive docs", () => {
    const context = buildKnowledgeContext(
      [
        doc,
        { ...doc, id: "b", status: "DRAFT", body: "draft secret" },
        { ...doc, id: "c", status: "ARCHIVED", body: "archived secret" },
        { ...doc, id: "d", organizationId: "two", body: "tenant secret" },
      ],
      "one"
    );
    expect(context.documents).toEqual([{ id: "a", title: "Derivación de aportes", version: 4 }]);
    expect(context.prompt).toContain(doc.body);
    expect(context.prompt).not.toContain("secret");
  });

  it("fails when there is no active document", () => {
    expect(() => buildKnowledgeContext([], "one")).toThrow(/activos/);
  });

  it("with a large base, always sends policies and picks relevant complete docs", () => {
    const policy: KnowledgeDocRow = {
      ...doc,
      id: "p",
      title: "Política del asistente: límites",
      body: "Nunca informar precios.",
    };
    const big = (id: string, title: string, word: string): KnowledgeDocRow => ({
      ...doc,
      id,
      title,
      body: `${word} `.repeat(4000),
    });
    const docs = [
      policy,
      big("m", "Medifé planes", "medife"),
      big("s", "SanCor planes", "sancor"),
      big("h", "Hominis planes", "hominis"),
    ];
    const context = buildKnowledgeContext(docs, "one", { query: "quiero info de Medifé" });
    const ids = context.documents.map((d) => d.id);
    expect(ids).toContain("p");
    expect(ids).toContain("m");
    expect(ids).not.toContain("s");
    expect(context.prompt.length).toBeLessThan(62000);
  });

  it("refuses when the pinned policies alone exceed the limit", () => {
    expect(() =>
      buildKnowledgeContext(
        [{ ...doc, title: "Política del asistente: x", body: "x".repeat(60001) }],
        "one"
      )
    ).toThrow(/límite/);
  });
});
