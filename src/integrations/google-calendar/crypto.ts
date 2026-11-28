/**
 * Sealing for Google OAuth material at rest (AES-256-GCM). The key is
 * GOOGLE_CALENDAR_TOKEN_KEY, separate from AUTH_SECRET so rotating the login
 * secret does not disconnect every calendar. Never log sealed or plain values.
 */
import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, timingSafeEqual } from "crypto";

const CONTEXT = "onlinesalud:google-calendar-token:v1";

function key(tokenKey: string): Buffer {
  return createHmac("sha256", Buffer.from(tokenKey, "base64")).update(CONTEXT).digest();
}

export function seal(plain: string, tokenKey: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key(tokenKey), iv);
  const ct = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  return ["g1", iv.toString("base64url"), ct.toString("base64url"), cipher.getAuthTag().toString("base64url")].join(".");
}

/** Null when sealed with another key or altered. */
export function unseal(sealed: string | null | undefined, tokenKey: string): string | null {
  if (!sealed) return null;
  const parts = sealed.split(".");
  if (parts.length !== 4 || parts[0] !== "g1") return null;
  try {
    const decipher = createDecipheriv("aes-256-gcm", key(tokenKey), Buffer.from(parts[1], "base64url"));
    decipher.setAuthTag(Buffer.from(parts[3], "base64url"));
    return Buffer.concat([decipher.update(Buffer.from(parts[2], "base64url")), decipher.final()]).toString("utf8");
  } catch {
    return null;
  }
}

export function randomToken(bytes = 32): string {
  return randomBytes(bytes).toString("base64url");
}

export function sha256(value: string): string {
  return createHash("sha256").update(value, "utf8").digest("hex");
}

export function pkceChallenge(verifier: string): string {
  return createHash("sha256").update(verifier, "ascii").digest("base64url");
}

export function sameHash(a: string, b: string): boolean {
  const x = Buffer.from(a, "utf8");
  const y = Buffer.from(b, "utf8");
  return x.length === y.length && timingSafeEqual(x, y);
}
