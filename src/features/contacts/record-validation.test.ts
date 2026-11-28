import { describe, expect, it } from "vitest";
import { DOCUMENT_CATEGORIES, documentMime } from "./record-validation";
describe("contact records validation", () => {
  it("offers health-plan document categories", () => {
    expect(DOCUMENT_CATEGORIES).toContain("DNI");
    expect(DOCUMENT_CATEGORIES).toContain("Recibo de sueldo");
  });
  it("detects allowed file signatures independently of the supplied extension", () => {
    expect(documentMime(Buffer.from("%PDF-1.7"))).toBe("application/pdf");
    expect(documentMime(Buffer.from([255,216,255,224]))).toBe("image/jpeg");
    expect(documentMime(Buffer.from([137,80,78,71,13,10,26,10]))).toBe("image/png");
    expect(documentMime(Buffer.from("<html>"))).toBeNull();
    expect(documentMime(Buffer.from(""))).toBeNull();
  });
});
