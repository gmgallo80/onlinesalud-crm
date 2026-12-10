/**
 * Canonical phone identity for Opciones de Salud CRM + WhatsApp Cloud API.
 *
 * ## Storage / matching format
 * Digits only, no "+". Argentine mobiles compatible with WhatsApp:
 *   54 + 9 + area + subscriber
 * Example: 5491131778707
 *
 * ## Rules (applied in order; function is idempotent)
 * 1. Strip spaces, dashes, parentheses, "+" and any non-digits.
 * 2. Strip leading `00` (international access prefix).
 * 3. Strip leading national `0` trunk (`011…` → `11…`).
 * 4. If already `549…` with length 12–15 → keep (canonical AR mobile / Meta wa_id).
 * 5. If `54…` without mobile `9` (e.g. `541131778707`) → insert `9` → `549…`.
 * 6. Historical local mobile with `15` after 2-digit area:
 *    `(AA)15(NNNNNNNN)` → `549` + AA + NNNNNNNN
 *    e.g. `11 15 3177-8707` / `111531778707` → `5491131778707`
 * 7. 10-digit local (`1131778707`, or `15XXXXXXXX`) → prefix `549`
 *    (bare `15…` without area is ambiguous; kept for backward compat).
 * 8. Otherwise return digit string unchanged (non-AR / unknown international).
 *
 * Do NOT use `displayPhone()` (or any visual format) as a match key.
 */

const NON_DIGITS = /\D/g;

export function normalizePhone(phone: string): string {
  let digits = phone.replace(NON_DIGITS, "");
  if (!digits) return "";

  if (digits.startsWith("00")) {
    digits = digits.slice(2);
  }

  // National trunk prefix 0 (011 3177-8707 → 1131778707)
  if (digits.startsWith("0") && digits.length >= 10) {
    digits = digits.replace(/^0+/, "");
  }

  // Already canonical AR WhatsApp / Meta wa_id style
  if (digits.startsWith("549") && digits.length >= 12 && digits.length <= 15) {
    return digits;
  }

  // Country 54 without mobile 9 (541131778707 → 5491131778707)
  if (
    digits.startsWith("54") &&
    !digits.startsWith("549") &&
    digits.length >= 12 &&
    digits.length <= 14
  ) {
    return `549${digits.slice(2)}`;
  }

  // Area (2 digits) + historical 15 + 8-digit subscriber
  // 11 15 3177-8707 → 111531778707 → 5491131778707
  const with15 = /^(\d{2})15(\d{8})$/.exec(digits);
  if (with15) {
    return `549${with15[1]}${with15[2]}`;
  }

  // Bare 15 + 8 digits (no area) — ambiguous; preserve prior CRM behavior
  if (digits.length === 10 && digits.startsWith("15")) {
    return `549${digits.slice(2)}`;
  }

  // 10-digit national mobile/local (11 3177-8707 → 1131778707)
  if (digits.length === 10) {
    return `549${digits}`;
  }

  if (digits.length === 11 && digits.startsWith("15")) {
    return `549${digits.slice(2)}`;
  }

  return digits;
}

/**
 * Human-readable AR mobile formatting for UI only.
 * Never persist or match on this value.
 */
export function displayPhone(phone: string): string {
  const digits = normalizePhone(phone);
  if (!digits) return "";

  // CABA / GBA mobiles: 549 11 XXXX-XXXX
  const ba = /^549(11)(\d{8})$/.exec(digits);
  if (ba) {
    const local = ba[2];
    return `+54 9 11 ${local.slice(0, 4)}-${local.slice(4)}`;
  }

  // Other AR mobiles: +54 9 … (no aggressive area split)
  if (digits.startsWith("549") && digits.length >= 12) {
    return `+54 9 ${digits.slice(3)}`;
  }

  if (digits.length >= 10) {
    return `+${digits}`;
  }

  return digits;
}

/** True when normalizePhone yields a plausible WhatsApp destination. */
export function isNormalizedWhatsAppPhone(phone: string): boolean {
  const digits = normalizePhone(phone);
  return digits.length >= 10 && digits.length <= 15 && /^\d+$/.test(digits);
}
