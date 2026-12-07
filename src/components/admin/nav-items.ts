import {
  BarChart3,
  CalendarDays,
  CheckSquare,
  GitBranch,
  Inbox,
  LayoutDashboard,
  Megaphone,
  Settings,
  UsersRound,
  ContactRound,
  Target,
  Receipt,
  Archive,
  Workflow,
} from "lucide-react";

import {
  canAccessAiPending,
  canManageAssistant,
  canManageLeads,
  canManageSettings,
  canManageUsers,
  canViewCampaigns,
  isAgent,
} from "@/lib/auth/policies";
import type { UserRole } from "@/lib/auth/types";

export type NavItem = {
  href: string;
  label: string;
  icon: typeof LayoutDashboard;
  exact?: boolean;
  show: (role: UserRole) => boolean;
};

/** Visibility only; every target page enforces the same policy server-side. */
export const NAV_ITEMS: NavItem[] = [
  {
    href: "/admin",
    label: "Inicio",
    icon: LayoutDashboard,
    exact: true,
    show: () => true,
  },
  {
    href: "/admin/contacts",
    label: "Contactos",
    icon: ContactRound,
    show: () => true,
  },
  {
    href: "/admin/leads",
    label: "Mis oportunidades",
    icon: Target,
    show: (role) => isAgent(role),
  },
  {
    href: "/admin/leads",
    label: "Oportunidades",
    icon: Target,
    show: (role) => !isAgent(role),
  },
  {
    href: "/admin/pipeline",
    label: "Mi tablero comercial",
    icon: GitBranch,
    show: (role) => isAgent(role),
  },
  {
    href: "/admin/pipeline",
    label: "Tablero comercial",
    icon: GitBranch,
    show: (role) => !isAgent(role),
  },
  {
    href: "/admin/ventas",
    label: "Mis ventas",
    icon: Receipt,
    show: (role) => isAgent(role),
  },
  {
    href: "/admin/ventas",
    label: "Ventas",
    icon: Receipt,
    show: (role) => !isAgent(role),
  },
  {
    href: "/admin/archivados",
    label: "Archivados",
    icon: Archive,
    show: () => true,
  },
  {
    href: "/admin/inbox",
    label: "Mis Conversaciones",
    icon: Inbox,
    show: (role) => isAgent(role),
  },
  {
    href: "/admin/inbox",
    label: "Conversaciones",
    icon: Inbox,
    show: (role) => !isAgent(role),
  },
  {
    href: "/admin/tasks",
    label: "Mis Tareas",
    icon: CheckSquare,
    show: (role) => isAgent(role),
  },
  {
    href: "/admin/tasks",
    label: "Tareas",
    icon: CheckSquare,
    show: (role) => !isAgent(role),
  },
  {
    href: "/admin/agenda",
    label: "Mi agenda",
    icon: CalendarDays,
    show: (role) => isAgent(role),
  },
  {
    href: "/admin/agenda",
    label: "Agenda",
    icon: CalendarDays,
    show: (role) => !isAgent(role),
  },
  {
    href: "/admin/reportes",
    label: "Reportes",
    icon: BarChart3,
    show: () => true,
  },
  {
    href: "/admin/automatizacion",
    label: "Automatización",
    icon: Workflow,
    show: (role) => canManageSettings(role),
  },
  {
    href: "/admin/campaigns",
    label: "Campañas",
    icon: Megaphone,
    show: (role) => canViewCampaigns(role),
  },
  {
    href: "/admin/users",
    label: "Equipo",
    icon: UsersRound,
    show: (role) => canManageUsers(role),
  },
  {
    href: "/admin/settings",
    label: "Configuración",
    icon: Settings,
    exact: true,
    show: (role) => canManageSettings(role),
  },
  {
    href: "/admin/settings/assistant",
    label: "Asistente IA",
    icon: Settings,
    show: (role) => canManageAssistant(role),
  },
  {
    href: "/admin/assistant/pending",
    label: "Pendientes IA",
    icon: Inbox,
    show: (role) => canAccessAiPending(role),
  },
];

export function navItemsFor(role: UserRole): NavItem[] {
  return NAV_ITEMS.filter((item) => item.show(role));
}
