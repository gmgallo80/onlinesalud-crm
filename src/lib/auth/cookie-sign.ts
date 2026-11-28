import type { SessionUser } from "@/lib/auth/types";

function toBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromBase64Url(value: string): Uint8Array {
  const padded = value.replace(/-/g, "+").replace(/_/g, "/");
  const padLen = (4 - (padded.length % 4)) % 4;
  const binary = atob(padded + "=".repeat(padLen));
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

async function hmacSign(payload: string, secret: string): Promise<string> {
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const signature = await crypto.subtle.sign(
    "HMAC",
    key,
    encoder.encode(payload)
  );
  return toBase64Url(new Uint8Array(signature));
}

async function hmacVerify(
  payload: string,
  signature: string,
  secret: string
): Promise<boolean> {
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["verify"]
  );
  try {
    const signatureBytes = fromBase64Url(signature);
    const signatureBuffer = new Uint8Array(signatureBytes).buffer;
    return await crypto.subtle.verify(
      "HMAC",
      key,
      signatureBuffer,
      encoder.encode(payload)
    );
  } catch {
    return false;
  }
}

export async function signSessionPayload(
  user: SessionUser,
  secret: string
): Promise<string> {
  const payload = toBase64Url(new TextEncoder().encode(JSON.stringify(user)));
  const signature = await hmacSign(payload, secret);
  return `${payload}.${signature}`;
}

export async function verifySessionCookie(
  cookieValue: string,
  secret: string
): Promise<SessionUser | null> {
  const dot = cookieValue.lastIndexOf(".");
  if (dot <= 0) return null;

  const payload = cookieValue.slice(0, dot);
  const signature = cookieValue.slice(dot + 1);
  if (!payload || !signature) return null;

  const valid = await hmacVerify(payload, signature, secret);
  if (!valid) return null;

  try {
    const json = new TextDecoder().decode(fromBase64Url(payload));
    const parsed = JSON.parse(json) as SessionUser;
    if (
      !parsed.id ||
      !parsed.email ||
      !parsed.fullName ||
      !parsed.role ||
      !parsed.organizationId ||
      !parsed.organizationSlug
    ) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}
