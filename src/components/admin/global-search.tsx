"use client";

import { withBase } from "@/lib/base-path";
import { useEffect, useRef, useState } from "react";
import { Search } from "lucide-react";

type Results = { contacts: { id: string; name: string; phone: string }[]; leads: { id: string; name: string; stage: string }[] };

/** Buscador de clientes (Ctrl/⌘ K): contactos y oportunidades a las que el usuario tiene acceso. */
export function GlobalSearch() {
  const input = useRef<HTMLInputElement>(null);
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  const [results, setResults] = useState<Results>({ contacts: [], leads: [] });
  const [active, setActive] = useState(0);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        input.current?.focus();
        setOpen(true);
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    if (q.trim().length < 2) {
      setResults({ contacts: [], leads: [] });
      return;
    }
    const ctrl = new AbortController();
    const t = window.setTimeout(() => {
      fetch(withBase(`/api/admin/search?q=${encodeURIComponent(q.trim())}`), { signal: ctrl.signal })
        .then((r) => (r.ok ? r.json() : { contacts: [], leads: [] }))
        .then((data: Results) => {
          setResults(data);
          setActive(0);
        })
        .catch(() => undefined);
    }, 200);
    return () => {
      window.clearTimeout(t);
      ctrl.abort();
    };
  }, [q]);

  const items = [
    ...results.leads.map((l) => ({ key: `l-${l.id}`, href: `/admin/leads/${l.id}`, title: l.name, sub: `Oportunidad · ${l.stage}` })),
    ...results.contacts.map((c) => ({ key: `c-${c.id}`, href: `/admin/contacts/${c.id}`, title: c.name, sub: `Contacto · ${c.phone}` })),
  ];

  function go(href: string) {
    setOpen(false);
    setQ("");
    window.location.assign(withBase(href));
  }

  return (
    <div className="relative hidden md:block">
      <div className="flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2">
        <Search className="size-4 text-slate-400" aria-hidden="true" />
        <input
          ref={input}
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
          onBlur={() => window.setTimeout(() => setOpen(false), 150)}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") {
              e.preventDefault();
              setActive((a) => Math.min(a + 1, items.length - 1));
            } else if (e.key === "ArrowUp") {
              e.preventDefault();
              setActive((a) => Math.max(a - 1, 0));
            } else if (e.key === "Enter") {
              e.preventDefault();
              if (items[active]) go(items[active]!.href);
              else if (q.trim()) go(`/admin/contacts?q=${encodeURIComponent(q.trim())}`);
            } else if (e.key === "Escape") {
              setOpen(false);
              input.current?.blur();
            }
          }}
          aria-label="Buscar un cliente"
          placeholder="Buscar un cliente (Ctrl K)"
          maxLength={80}
          className="w-48 bg-transparent text-sm outline-none lg:w-72"
        />
      </div>
      {open && q.trim().length >= 2 ? (
        <div className="absolute left-0 top-full z-50 mt-1 w-[26rem] overflow-hidden rounded-lg border border-slate-200 bg-white shadow-lg">
          {items.length ? (
            <ul role="listbox">
              {items.map((it, i) => (
                <li key={it.key} role="option" aria-selected={i === active}>
                  <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => go(it.href)} className={`block w-full px-3 py-2 text-left text-sm ${i === active ? "bg-teal-50" : "hover:bg-slate-50"}`}>
                    <span className="font-medium text-slate-900">{it.title}</span>
                    <span className="block text-xs text-slate-500">{it.sub}</span>
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="px-3 py-3 text-sm text-slate-500">Sin resultados.</p>
          )}
        </div>
      ) : null}
    </div>
  );
}
