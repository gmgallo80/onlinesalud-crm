import { env } from "@/lib/env";

/** Contact for privacy requests. Configure NEXT_PUBLIC_LEGAL_EMAIL. */
export function LegalContact({ subject }: { subject?: string }) {
  const email = env.NEXT_PUBLIC_LEGAL_EMAIL?.trim();
  if (!email) return <span>los canales de contacto de Opciones de Salud</span>;
  const href = `mailto:${email}${subject ? `?subject=${encodeURIComponent(subject)}` : ""}`;
  return (
    <a className="font-medium text-brand underline" href={href}>
      {email}
    </a>
  );
}
