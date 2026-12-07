"use server";

import { withBase } from "@/lib/base-path";
import { AuthError } from "next-auth";
import { redirect } from "next/navigation";

import { signIn } from "@/auth";
import {
  buildDemoUser,
  createDemoSession,
  destroyAllSessions,
} from "@/lib/auth/session";
import { isUserRole } from "@/lib/auth/types";
import { isDemoAuthAllowed } from "@/lib/env";

export async function loginWithPassword(formData: FormData) {
  const email = String(formData.get("email") ?? "").trim();
  const password = String(formData.get("password") ?? "");

  if (!email || !password) {
    redirect("/login?error=invalid_credentials");
  }

  try {
    await signIn("credentials", {
      email,
      password,
      // Absolute path (with basePath): Auth.js resolves it against AUTH_URL's origin.
      redirectTo: withBase("/admin"),
    });
  } catch (error) {
    if (error instanceof AuthError) {
      redirect("/login?error=invalid_credentials");
    }
    throw error;
  }
}

export async function loginDemo(formData: FormData) {
  if (!isDemoAuthAllowed()) {
    redirect("/login?error=demo_disabled");
  }

  const role = formData.get("role");
  if (!isUserRole(role)) {
    redirect("/login?error=invalid_role");
  }

  const user = buildDemoUser(role);
  await createDemoSession(user);
  redirect("/admin");
}

export async function logout() {
  await destroyAllSessions();
  redirect("/login");
}
