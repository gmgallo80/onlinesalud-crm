"use client";

import { useEffect, useState } from "react";
import { Monitor, Moon, Sun } from "lucide-react";
import { useTheme } from "next-themes";

const OPTIONS = [
  { value: "light", label: "Claro", Icon: Sun },
  { value: "dark", label: "Oscuro", Icon: Moon },
  { value: "system", label: "Como el sistema", Icon: Monitor },
] as const;

/** Botón del encabezado: alterna claro → oscuro → sistema. */
export function ThemeToggle() {
  const { theme, setTheme } = useTheme();
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  const current = OPTIONS.find((o) => o.value === theme) ?? OPTIONS[0];
  const next = OPTIONS[(OPTIONS.indexOf(current) + 1) % OPTIONS.length]!;
  const Icon = mounted ? current.Icon : Sun;
  return (
    <button
      type="button"
      onClick={() => setTheme(next.value)}
      className="inline-flex size-10 items-center justify-center rounded-md border border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
      aria-label={`Tema: ${mounted ? current.label : "Claro"}. Cambiar a ${next.label}`}
      title={`Tema: ${mounted ? current.label : "Claro"} (clic para ${next.label.toLowerCase()})`}
    >
      <Icon className="size-5" />
    </button>
  );
}
