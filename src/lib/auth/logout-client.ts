import { withBase } from "@/lib/base-path";
import { LOGIN_PATH } from "@/lib/auth/logout-redirect";

export const LOGOUT_ENDPOINT = withBase("/api/auth/logout");

export interface LogoutDeps {
  fetch: (input: string, init: RequestInit) => Promise<Response>;
  /** Receives a relative path; the browser resolves it against the public origin. */
  navigate: (path: string) => void;
}

/**
 * Invalidates the session, then navigates to the login page.
 *
 * `redirect: "manual"` keeps the browser from following the server's
 * Location: behind Plesk/Passenger any absolute URL produced upstream would
 * point at the internal listener (`localhost:3000`). Set-Cookie headers on
 * the redirect response still apply. Navigation happens even if the request
 * fails: `/login` sends a still-authenticated user back to `/admin`.
 */
export async function performLogout({ fetch, navigate }: LogoutDeps): Promise<void> {
  try {
    await fetch(LOGOUT_ENDPOINT, {
      method: "POST",
      credentials: "same-origin",
      cache: "no-store",
      redirect: "manual",
    });
  } catch {
    // Network failure: fall through to /login, which re-checks the session.
  }
  navigate(LOGIN_PATH);
}

/** Submit handler for the "Salir" form; ignores repeated submits. */
export function createLogoutSubmitHandler(deps: LogoutDeps) {
  let inFlight: Promise<void> | null = null;
  return (event: { preventDefault: () => void }): Promise<void> => {
    event.preventDefault();
    inFlight ??= performLogout(deps);
    return inFlight;
  };
}
