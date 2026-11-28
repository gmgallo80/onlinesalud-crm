export { DOCUMENT_CATEGORIES } from "./document-categories";
export const MAX_DOCUMENT_SIZE = 5 * 1024 * 1024;
export function documentMime(bytes: Uint8Array): string | null {
  if (Buffer.from(bytes.subarray(0, 5)).toString() === "%PDF-") return "application/pdf";
  if (bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255) return "image/jpeg";
  if (Buffer.from(bytes.subarray(0, 8)).equals(Buffer.from([137,80,78,71,13,10,26,10]))) return "image/png";
  return null;
}
