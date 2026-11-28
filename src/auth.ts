import NextAuth from "next-auth";
import Credentials from "next-auth/providers/credentials";
import { eq, and } from "drizzle-orm";
import { z } from "zod";

import { authConfig } from "@/auth.config";
import { db, isDbConfigured } from "@/db";
import { organizations, users } from "@/db/schema";
import { verifyPassword } from "@/lib/auth/password";
import type { UserRole } from "@/lib/auth/types";
import { env } from "@/lib/env";

const credentialsSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

declare module "next-auth" {
  interface User {
    role: UserRole;
    organizationId: string;
    organizationSlug: string;
    fullName: string;
  }

  interface Session {
    user: {
      id: string;
      email: string;
      role: UserRole;
      organizationId: string;
      organizationSlug: string;
      fullName: string;
      name?: string | null;
      image?: string | null;
    };
  }
}

declare module "@auth/core/jwt" {
  interface JWT {
    role?: UserRole;
    organizationId?: string;
    organizationSlug?: string;
    fullName?: string;
  }
}

export const { handlers, auth, signIn, signOut } = NextAuth({
  ...authConfig,
  providers: [
    Credentials({
      name: "credentials",
      credentials: {
        email: { label: "Email", type: "email" },
        password: { label: "Password", type: "password" },
      },
      authorize: async (credentials) => {
        const parsed = credentialsSchema.safeParse(credentials);
        if (!parsed.success) return null;
        if (!isDbConfigured()) return null;

        const email = parsed.data.email.toLowerCase().trim();
        const [user] = await db
          .select({
            id: users.id,
            email: users.email,
            fullName: users.fullName,
            role: users.role,
            isActive: users.isActive,
            passwordHash: users.passwordHash,
            organizationId: users.organizationId,
            orgSlug: organizations.slug,
          })
          .from(users)
          .innerJoin(organizations, eq(organizations.id, users.organizationId))
          .where(and(eq(users.email, email), eq(users.isActive, true)))
          .limit(1);

        if (!user?.passwordHash) return null;

        const ok = await verifyPassword(parsed.data.password, user.passwordHash);
        if (!ok) return null;

        return {
          id: user.id,
          email: user.email,
          name: user.fullName,
          fullName: user.fullName,
          role: user.role,
          organizationId: user.organizationId,
          organizationSlug: user.orgSlug,
        };
      },
    }),
  ],
  callbacks: {
    ...authConfig.callbacks,
    jwt({ token, user }) {
      if (user) {
        token.role = user.role;
        token.organizationId = user.organizationId;
        token.organizationSlug = user.organizationSlug;
        token.fullName = user.fullName;
      }
      return token;
    },
    session({ session, token }) {
      if (session.user) {
        session.user.id = token.sub ?? "";
        session.user.role = (token.role as UserRole) ?? "AGENT";
        session.user.organizationId = token.organizationId ?? "";
        session.user.organizationSlug =
          token.organizationSlug ?? env.NEXT_PUBLIC_ORG_SLUG;
        session.user.fullName = token.fullName ?? session.user.name ?? "";
        session.user.email = session.user.email ?? "";
      }
      return session;
    },
  },
  secret: process.env.AUTH_SECRET ?? env.DEMO_AUTH_SECRET,
});
