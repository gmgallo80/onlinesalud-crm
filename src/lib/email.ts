/**
 * Write-time email normalization: trim + lowercase, empty → null.
 * Not an identity key: contacts are never deduplicated or merged by email
 * (families and offices share addresses).
 */
export function normalizeEmail(value: string | null | undefined): string | null {
  if (typeof value !== "string") return null;
  const normalized = value.trim().toLowerCase();
  return normalized === "" ? null : normalized;
}
