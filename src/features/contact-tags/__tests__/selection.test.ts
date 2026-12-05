import { describe, expect, it } from "vitest";

import { MAX_TAGS_PER_CONTACT, validateTagSelection } from "@/features/contact-tags/selection";

const groups = [
  { id: "g-int", name: "Interés", isExclusive: false },
  { id: "g-temp", name: "Temperatura", isExclusive: true },
];
const tags = [
  { id: "t-aportes", groupId: "g-int", isActive: true, name: "Derivación de aportes" },
  { id: "t-mono", groupId: "g-int", isActive: true, name: "Monotributo" },
  { id: "t-old", groupId: "g-int", isActive: false, name: "Vieja" },
  { id: "t-frio", groupId: "g-temp", isActive: true, name: "Frío" },
  { id: "t-caliente", groupId: "g-temp", isActive: true, name: "Caliente" },
];

describe("validateTagSelection", () => {
  it("accepts several tags from a non-exclusive group and dedupes", () => {
    expect(validateTagSelection(["t-aportes", "t-mono", "t-aportes"], [], tags, groups)).toEqual(["t-aportes", "t-mono"]);
  });

  it("allows one tag per exclusive group", () => {
    expect(validateTagSelection(["t-frio", "t-mono"], [], tags, groups)).toEqual(["t-frio", "t-mono"]);
    expect(() => validateTagSelection(["t-frio", "t-caliente"], [], tags, groups)).toThrow(/una sola/);
  });

  it("rejects unknown tags (e.g. from another organization)", () => {
    expect(() => validateTagSelection(["t-otra-org"], [], tags, groups)).toThrow(/no válida/);
  });

  it("keeps an inactive tag already assigned but never adds it anew", () => {
    expect(validateTagSelection(["t-old"], ["t-old"], tags, groups)).toEqual(["t-old"]);
    expect(() => validateTagSelection(["t-old"], [], tags, groups)).toThrow(/desactivada/);
  });

  it("caps the number of tags per contact", () => {
    const many = Array.from({ length: MAX_TAGS_PER_CONTACT + 1 }, (_, i) => `x${i}`);
    expect(() => validateTagSelection(many, [], tags, groups)).toThrow(/Máximo/);
  });

  it("empty selection removes everything", () => {
    expect(validateTagSelection([], ["t-mono"], tags, groups)).toEqual([]);
  });
});
