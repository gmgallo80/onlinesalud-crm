"use client";

import { LogOut } from "lucide-react";
import { useMemo, useState } from "react";

import { Button } from "@/components/ui/button";
import {
  createLogoutSubmitHandler,
  LOGOUT_ENDPOINT,
} from "@/lib/auth/logout-client";

/**
 * Without JS the native POST still works (303 with a relative Location).
 * With JS the browser never follows a server-provided Location.
 */
export function LogoutButton() {
  const [pending, setPending] = useState(false);
  const onSubmit = useMemo(
    () =>
      createLogoutSubmitHandler({
        fetch: (input, init) => window.fetch(input, init),
        navigate: (path) => window.location.replace(path),
      }),
    []
  );

  return (
    <form
      action={LOGOUT_ENDPOINT}
      method="post"
      onSubmit={(event) => {
        setPending(true);
        void onSubmit(event);
      }}
    >
      <Button
        type="submit"
        variant="outline"
        size="sm"
        className="min-h-10"
        disabled={pending}
        aria-busy={pending}
      >
        <LogOut className="size-4" />
        <span className="hidden sm:inline">Salir</span>
      </Button>
    </form>
  );
}
