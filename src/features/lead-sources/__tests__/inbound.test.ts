import { describe, expect, it } from "vitest";

import { parseInboundLead, parseIncomeType, slugSourceKey } from "../inbound";

describe("inbound leads", () => {
  it("reads Spanish field names and splits the full name", () => {
    const l = parseInboundLead({ nombre_completo: "Ana María Pérez", telefono: "11 5555-1234", edades: "42, 40, 8", situacion: "Monotributista", provincia: "Córdoba", pedido: 1559995 });
    expect(l).toMatchObject({ firstName: "Ana", lastName: "María Pérez", phone: "11 5555-1234", ages: [42, 40, 8], incomeType: "MONOTRIBUTO", zone: "Córdoba", externalId: "1559995" });
  });

  it("reads English names, single age and spouse age", () => {
    const l = parseInboundLead({ firstName: "John", lastName: "Doe", phone: "+5491155551234", age: "35", spouseAge: 33, email: "JOHN@MAIL.COM" });
    expect(l).toMatchObject({ firstName: "John", ages: [35, 33], email: "john@mail.com" });
  });

  it("requires a phone", () => {
    expect(() => parseInboundLead({ nombre: "X" })).toThrow(/Teléfono/);
    expect(() => parseInboundLead("x")).toThrow();
  });

  it("maps income situations", () => {
    expect(parseIncomeType("Relación de dependencia")).toBe("RELACION_DEPENDENCIA");
    expect(parseIncomeType("particular")).toBe("PARTICULAR");
    expect(parseIncomeType("PARTICULAR")).toBe("PARTICULAR");
    expect(parseIncomeType("otro")).toBeNull();
  });

  it("slugs source keys", () => {
    expect(slugSourceKey("Elegimejor Avalián")).toBe("Elegimejor_Avalian");
  });
});
