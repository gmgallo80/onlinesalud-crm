import { destroyAllSessions } from "@/lib/auth/session";
import { logoutRedirectResponse } from "@/lib/auth/logout-redirect";

export async function POST() {
  await destroyAllSessions();
  return logoutRedirectResponse();
}
