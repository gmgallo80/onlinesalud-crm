"use client";

import { withBase } from "@/lib/base-path";
import { useEffect } from "react";

/** Sends a heartbeat every minute while a CRM tab is visible (connection activity report). */
export function PresencePing() {
  useEffect(() => {
    const ping = () => {
      if (document.visibilityState === "visible") fetch(withBase("/api/admin/presence"), { method: "POST", keepalive: true }).catch(() => undefined);
    };
    ping();
    const id = window.setInterval(ping, 60_000);
    document.addEventListener("visibilitychange", ping);
    return () => {
      window.clearInterval(id);
      document.removeEventListener("visibilitychange", ping);
    };
  }, []);
  return null;
}
