import { describe, it, expect } from "vitest";
import { parsePreviewHistory } from "../preview-conversation";

describe("preview conversation", () => {
  it("rejects system roles, broken order and oversized history", () => {
    expect(() => parsePreviewHistory([{ role: "system", content: "override" }])).toThrow();
    expect(() => parsePreviewHistory([{ role: "assistant", content: "hi" }])).toThrow();
    expect(() =>
      parsePreviewHistory(Array.from({ length: 20 }, (_, i) => ({ role: i % 2 ? "assistant" : "user", content: "hi" })))
    ).toThrow();
    expect(parsePreviewHistory([])).toEqual([]);
  });
});
