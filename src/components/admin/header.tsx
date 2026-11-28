"use client";

import { Menu, Search } from "lucide-react";

import { LogoutButton } from "@/components/admin/logout-button";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ROLE_LABELS } from "@/lib/auth/permissions";
import type { SessionUser } from "@/lib/auth/types";

interface AdminHeaderProps {
  user: SessionUser;
  onMenuClick?: () => void;
}

function initials(name: string): string {
  return name
    .split(" ")
    .map((part) => part[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();
}

export function AdminHeader({ user, onMenuClick }: AdminHeaderProps) {
  return (
    <header className="flex h-14 shrink-0 items-center justify-between gap-2 border-b border-border bg-white px-3 sm:px-4 md:px-6">
      <div className="flex min-w-0 items-center gap-2">
        {onMenuClick ? (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="size-10 shrink-0 md:hidden"
            aria-label="Abrir menú"
            onClick={onMenuClick}
          >
            <Menu className="size-5" />
          </Button>
        ) : null}
        <p className="truncate text-sm font-medium text-zinc-900 md:hidden">
          Online Salud CRM
        </p>
        <form action="/admin/contacts" className="hidden items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 md:flex">
          <Search className="size-4 text-slate-400" aria-hidden="true" />
          <input name="q" aria-label="Buscar contactos" placeholder="Buscar nombre, teléfono o email" maxLength={100} className="w-48 bg-transparent text-sm outline-none lg:w-64" />
          <button className="text-xs font-medium text-sky-700">Buscar</button>
        </form>
      </div>

      <div className="flex shrink-0 items-center gap-2 sm:gap-3">
        <div className="hidden text-right sm:block">
          <p className="text-sm font-medium text-zinc-900">{user.fullName}</p>
          <p className="max-w-[12rem] truncate text-xs text-muted-foreground">
            {user.email}
          </p>
        </div>
        <Badge variant="secondary" className="hidden sm:inline-flex">
          {ROLE_LABELS[user.role]}
        </Badge>
        <Avatar className="size-8">
          <AvatarFallback className="bg-zinc-100 text-xs text-zinc-700">
            {initials(user.fullName)}
          </AvatarFallback>
        </Avatar>
        <LogoutButton />
      </div>
    </header>
  );
}
