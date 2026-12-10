"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { X } from "lucide-react";

import { BrandLogo } from "@/components/brand/brand-logo";
import { navItemsFor } from "@/components/admin/nav-items";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { UserRole } from "@/lib/auth/types";
import { isAgent } from "@/lib/auth/policies";

interface AdminSidebarProps {
  role: UserRole;
  onNavigate?: () => void;
}

export function AdminSidebar({ role, onNavigate }: AdminSidebarProps) {
  const pathname = usePathname();
  const items = navItemsFor(role);
  const administrationIndex = items.findIndex(item =>
    item.href === "/admin/campaigns" || item.href === "/admin/users" || item.href.startsWith("/admin/settings"));

  return (
    <aside className="flex h-full w-60 max-w-[85vw] shrink-0 flex-col border-r border-slate-200 bg-white text-slate-700">
      <div className="flex h-24 items-center justify-between gap-2 border-b border-slate-100 px-5">
        <Link href="/admin" className="min-w-0" onClick={onNavigate} aria-label="Opciones de Salud CRM">
          <BrandLogo variant="dark" className="h-9 w-auto" />
        </Link>
        {onNavigate ? (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="size-10 shrink-0 md:hidden"
            aria-label="Cerrar menú"
            onClick={onNavigate}
          >
            <X className="size-5" />
          </Button>
        ) : null}
      </div>

      <nav aria-label="Navegación principal" className="flex-1 space-y-1 overflow-y-auto p-3">
        {items.map(({ href, label, icon: Icon, exact }, index) => {
          const active = exact
            ? pathname === href
            : pathname === href || pathname.startsWith(`${href}/`);

          return (
            <div key={`${href}-${label}`}>
            {index === administrationIndex ? <p className="mb-2 mt-5 px-3 text-[10px] font-semibold uppercase tracking-widest text-slate-400">Administración</p> : null}
            <Link
              href={href}
              onClick={onNavigate}
              aria-current={active ? "page" : undefined}
              className={cn(
                "flex min-h-11 items-center gap-3 rounded-md px-3 py-2.5 text-sm font-medium transition-colors",
                active
                  ? "bg-brand-soft text-brand-hover shadow-[inset_3px_0_0_0_var(--brand)]"
                  : "text-slate-600 hover:bg-slate-50 hover:text-slate-950"
              )}
            >
              <Icon className="size-5 shrink-0" />
              <span className="truncate">{label}</span>
            </Link>
            </div>
          );
        })}
      </nav>

      <div className="border-t border-slate-100 p-4">
        <p className="text-xs text-slate-500">
          {isAgent(role)
            ? "Tus relaciones, tus oportunidades"
            : "Opciones de Salud · Ventas"}
        </p>
      </div>
    </aside>
  );
}
