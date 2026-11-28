/**
 * OAuth 2.0 (web server flow) helpers for the Calendar connection. This is
 * NOT the CRM login: it only links a Google Workspace account to an already
 * authenticated CRM user.
 */
import { sha256, sameHash } from "./crypto";

const AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
const ISSUERS = new Set(["accounts.google.com", "https://accounts.google.com"]);

export function buildAuthorizationUrl(input: {
  clientId: string;
  redirectUri: string;
  scopes: readonly string[];
  state: string;
  codeChallenge: string;
  nonce: string;
  domain: string;
  loginHint?: string;
}): string {
  const q = new URLSearchParams({
    client_id: input.clientId,
    redirect_uri: input.redirectUri,
    response_type: "code",
    scope: input.scopes.join(" "),
    access_type: "offline",
    include_granted_scopes: "true",
    // Always ask again so Google returns a refresh token on reconnect.
    prompt: "consent select_account",
    state: input.state,
    code_challenge: input.codeChallenge,
    code_challenge_method: "S256",
    nonce: input.nonce,
    // UI hint only; the domain is enforced from the verified ID token claims.
    hd: input.domain,
  });
  if (input.loginHint) q.set("login_hint", input.loginHint);
  return `${AUTH_URL}?${q.toString()}`;
}

export type VerifiedGoogleIdentity = { sub: string; email: string };

export class GoogleIdentityError extends Error {
  constructor(readonly code: "INVALID_TOKEN" | "WRONG_DOMAIN" | "UNVERIFIED_EMAIL") {
    super(code);
    this.name = "GoogleIdentityError";
  }
}

function decodeClaims(idToken: string): Record<string, unknown> | null {
  const parts = idToken.split(".");
  if (parts.length !== 3) return null;
  try {
    const claims = JSON.parse(Buffer.from(parts[1], "base64url").toString("utf8"));
    return claims && typeof claims === "object" ? (claims as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

/**
 * The ID token arrives in the server-to-server token response (TLS, client
 * secret), so per Google's OpenID Connect guide its signature need not be
 * re-checked; every claim still is. The domain comes from `hd` AND the
 * verified email, never from anything the browser sent.
 */
export function verifyIdentityClaims(
  idToken: string | undefined,
  expected: { clientId: string; nonceHash: string; domain: string; now: Date }
): VerifiedGoogleIdentity {
  const claims = idToken ? decodeClaims(idToken) : null;
  if (!claims) throw new GoogleIdentityError("INVALID_TOKEN");
  const { iss, aud, exp, nonce, sub, email, email_verified: verified, hd } = claims;
  const audOk = aud === expected.clientId || (Array.isArray(aud) && aud.includes(expected.clientId));
  if (
    typeof iss !== "string" ||
    !ISSUERS.has(iss) ||
    !audOk ||
    typeof exp !== "number" ||
    exp * 1000 <= expected.now.getTime() ||
    typeof nonce !== "string" ||
    !sameHash(sha256(nonce), expected.nonceHash) ||
    typeof sub !== "string" ||
    !sub
  ) {
    throw new GoogleIdentityError("INVALID_TOKEN");
  }
  if (typeof email !== "string" || (verified !== true && verified !== "true")) throw new GoogleIdentityError("UNVERIFIED_EMAIL");
  const normalized = email.trim().toLowerCase();
  const domain = expected.domain.toLowerCase();
  if (hd !== domain || !normalized.endsWith(`@${domain}`)) throw new GoogleIdentityError("WRONG_DOMAIN");
  return { sub, email: normalized };
}

export function grantedScopes(scope: string): Set<string> {
  return new Set(scope.split(/\s+/).filter(Boolean));
}
