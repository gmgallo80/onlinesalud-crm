import { describe, expect, it } from "vitest";
import { cleanIntranetMarkdown, intranetFilesToDocuments } from "../intranet-content";

const long = "Texto útil sobre el plan. ".repeat(10);

describe("intranet content import", () => {
  it("keeps only customer-safe sections and excludes internal pages", () => {
    const { documents, skipped } = intranetFilesToDocuments([
      { path: "faq.md", text: `---\ntitle: "Preguntas Frecuentes"\n---\n${long}` },
      { path: "prepagas/medife/planes.md", text: `---\ntitle: "Planes"\n---\n${long}` },
      { path: "prepagas/medife/cotizador.md", text: long },
      { path: "patologias/semaforo.md", text: long },
      { path: "herramientas/cierre-comercial.md", text: long },
      { path: "prepagas/medife/index.md", text: "[![](/img/a.webp)](/x)" },
    ]);
    expect(documents.map((d) => [d.seedKey, d.title, d.categorySlug])).toEqual([
      ["intranet.faq", "Preguntas Frecuentes", "faq"],
      ["intranet.prepagas.medife.planes", "Medifé · Planes", "prepagas"],
    ]);
    expect(skipped).toEqual(
      expect.arrayContaining([
        { path: "prepagas/medife/cotizador.md", reason: "EXCLUDED" },
        { path: "prepagas/medife/index.md", reason: "EMPTY" },
      ])
    );
  });

  it("makes duplicate titles unique", () => {
    const { documents } = intranetFilesToDocuments([
      { path: "aportes/a.md", text: `---\ntitle: "X"\n---\n${long}` },
      { path: "aportes/b.md", text: `---\ntitle: "X"\n---\n${long}` },
    ]);
    expect(documents.map((d) => d.title)).toEqual(["X", "X (2)"]);
  });

  it("strips images and html, keeps link text", () => {
    expect(
      cleanIntranetMarkdown('Hola ![](/i.png) <b>mundo</b> [ver planes](/prepagas/)\n\n\n\nFin')
    ).toBe("Hola  mundo ver planes\n\nFin");
  });
});
