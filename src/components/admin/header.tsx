"use client";

import { Menu } from "lucide-react";

import { GlobalSearch } from "@/components/admin/global-search";
import { PresencePing } from "@/components/admin/presence-ping";
import { ThemeToggle } from "@/components/theme/theme-toggle";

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
          Opciones de Salud CRM
        </p>
        <GlobalSearch />
        <PresencePing />
      </div>

      <div className="flex shrink-0 items-center gap-2 sm:gap-3">
        <ThemeToggle />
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
