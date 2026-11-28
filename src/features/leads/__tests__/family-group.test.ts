import { describe, expect, it } from "vitest";
import { familyGroupFromFormData, normalizeFamilyGroup, summarizeFamilyGroup } from "../family-group";

describe("normalizeFamilyGroup", () => {
  it("drops invalid rows and ages", () => {
    expect(normalizeFamilyGroup("x")).toEqual([]);
    expect(
      normalizeFamilyGroup([{ relation: "TITULAR", age: "42" }, { relation: "HIJO", age: 200 }, null, {}])
    ).toEqual([
      { relation: "TITULAR", age: 42 },
      { relation: "HIJO", age: null },
    ]);
  });

  it("keeps a single titular and spouse, titular first", () => {
    const out = normalizeFamilyGroup([
      { relation: "HIJO", age: 5 },
      { relation: "TITULAR", age: 40 },
      { relation: "TITULAR", age: 70 },
      { relation: "CONYUGE", age: 39 },
      { relation: "CONYUGE", age: 38 },
    ]);
    expect(out[0]).toEqual({ relation: "TITULAR", age: 40 });
    expect(out.filter((m) => m.relation === "TITULAR")).toHaveLength(1);
    expect(out.filter((m) => m.relation === "CONYUGE")).toHaveLength(1);
    expect(out.filter((m) => m.relation === "OTRO")).toHaveLength(2);
  });
});

describe("familyGroupFromFormData", () => {
  it("reads indexed fields", () => {
    const fd = new FormData();
    fd.set("family_relation_0", "TITULAR");
    fd.set("family_age_0", "35");
    fd.set("family_relation_2", "HIJO");
    fd.set("family_age_2", "3");
    expect(familyGroupFromFormData(fd)).toEqual([
      { relation: "TITULAR", age: 35 },
      { relation: "HIJO", age: 3 },
    ]);
  });
});

describe("summarizeFamilyGroup", () => {
  it("summarizes", () => {
    expect(
      summarizeFamilyGroup([
        { relation: "TITULAR", age: 42 },
        { relation: "CONYUGE", age: 40 },
        { relation: "HIJO", age: 8 },
        { relation: "HIJO", age: null },
      ])
    ).toBe("Titular 42 · Cónyuge 40 · 2 hijos (8, s/e)");
    expect(summarizeFamilyGroup([])).toBe("");
  });
});
