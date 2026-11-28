import type { NextAuthConfig } from "next-auth";

/**
 * Edge-safe Auth.js config (no DB / bcrypt / Node-only imports).
 * Used by `src/proxy.ts` via `auth()` so session checks share the same
 * JWT decryption path as Auth.js — never a parallel `getToken()` setup.
 *
 * Full providers + authorize live in `src/auth.ts`.
 */
export const authConfig = {
  providers: [],
  session: {
    strategy: "jwt",
    maxAge: 60 * 60 * 24 * 7,
  },
  pages: {
    signIn: "/login",
  },
  trustHost: true,
  secret: process.env.AUTH_SECRET,
  callbacks: {
    authorized() {
      // Authorization for protected routes is handled explicitly in proxy.ts
      // so demo-auth (dev-only) can coexist without a second JWT parser.
      return true;
    },
  },
} satisfies NextAuthConfig;
