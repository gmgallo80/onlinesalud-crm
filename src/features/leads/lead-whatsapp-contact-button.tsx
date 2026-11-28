"use client";

import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { toast } from "sonner";

import { contactLeadViaWhatsApp } from "@/features/leads/actions";

type Props = {
  leadId: string;
  /** true when last_customer_message_at is within 24h */
  withinSession: boolean;
  /** Hide commercial CTA for NO_LEAD */
  isNoLead: boolean;
};

/**
 * Lead Detail WhatsApp CTA:
 * - Session open → open Inbox (no template)
 * - Session closed → send the PRIMER_CONTACTO template, then Inbox
 */
export function LeadWhatsAppContactButton({
  leadId,
  withinSession,
  isNoLead,
}: Props) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  if (isNoLead) {
    return null;
  }

  const label = withinSession
    ? "Abrir conversación"
    : "Contactar por WhatsApp";

  function onClick() {
    startTransition(async () => {
      const result = await contactLeadViaWhatsApp(leadId);
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      if (result.mode === "template_sent") {
        toast.success(
          result.alreadySent
            ? "Plantilla ya enviada — abriendo Inbox"
            : "Plantilla enviada — abriendo Inbox"
        );
      }
      router.push(result.inboxUrl);
      router.refresh();
    });
  }

  return (
    <button
      type="button"
      disabled={pending}
      onClick={onClick}
      className="inline-flex min-h-11 items-center justify-center rounded-md bg-zinc-900 px-4 text-sm font-medium text-white hover:bg-zinc-800 disabled:opacity-60"
    >
      {pending ? "Procesando…" : label}
    </button>
  );
}
