import Link from "next/link";
import { CalendarCheck2, CircleAlert, CloudOff, Link2Off, RefreshCw, Repeat } from "lucide-react";

import { formatTime } from "@/lib/datetime";
import { cn } from "@/lib/utils";

import { STATUS_LABELS, SYNC_LABELS, TYPE_LABELS, type AppointmentStatus, type AppointmentType, type SyncStatus } from "./domain";

export const TYPE_STYLES: Record<AppointmentType, string> = {
  VIDEO_CALL: "border-teal-200 bg-teal-50 text-teal-800",
  MEETING: "border-violet-200 bg-violet-50 text-violet-800",
  CALL: "border-emerald-200 bg-emerald-50 text-emerald-800",
};

const STATUS_STYLES: Record<AppointmentStatus, string> = {
  PROPOSED: "border-dashed border-slate-300 bg-white text-slate-600",
  CONFIRMED: "border-sky-300 bg-sky-600 text-white",
  DONE: "border-emerald-200 bg-emerald-50 text-emerald-800",
  CANCELLED: "border-slate-200 bg-slate-100 text-slate-500 line-through",
  NO_SHOW: "border-rose-200 bg-rose-50 text-rose-700",
};

const SYNC_STYLES: Record<SyncStatus, string> = {
  LOCAL_ONLY: "border-slate-200 bg-slate-50 text-slate-600",
  PENDING: "border-amber-200 bg-amber-50 text-amber-800",
  SYNCED: "border-emerald-200 bg-emerald-50 text-emerald-700",
  ERROR: "border-rose-200 bg-rose-50 text-rose-700",
  NEEDS_RECONNECT: "border-orange-200 bg-orange-50 text-orange-800",
  UNSUPPORTED: "border-violet-200 bg-violet-50 text-violet-800",
};

const SYNC_ICONS = {
  LOCAL_ONLY: CloudOff,
  PENDING: RefreshCw,
  SYNCED: CalendarCheck2,
  ERROR: CircleAlert,
  NEEDS_RECONNECT: Link2Off,
  UNSUPPORTED: Repeat,
} as const;

const pill = "inline-flex items-center gap-1 whitespace-nowrap rounded-full border px-2.5 py-0.5 text-xs font-medium";

export function TypeBadge({ type }: { type: AppointmentType }) {
  return <span className={cn(pill, TYPE_STYLES[type])}>{TYPE_LABELS[type]}</span>;
}

export function StatusBadge({ status }: { status: AppointmentStatus }) {
  return <span className={cn(pill, STATUS_STYLES[status])}>{STATUS_LABELS[status]}</span>;
}

export function SyncBadge({ status, compact = false }: { status: SyncStatus; compact?: boolean }) {
  const Icon = SYNC_ICONS[status];
  return (
    <span className={cn(pill, SYNC_STYLES[status])} title={`Google Calendar: ${SYNC_LABELS[status]}`}>
      <Icon className="size-3.5" aria-hidden />
      {compact ? <span className="sr-only">{SYNC_LABELS[status]}</span> : SYNC_LABELS[status]}
    </span>
  );
}

export type AgendaCardItem = {
  id: string;
  type: AppointmentType;
  status: AppointmentStatus;
  title: string;
  startsAt: Date;
  endsAt: Date;
  location: string | null;
  assigneeName: string;
  syncStatus: SyncStatus;
  contact: { id: string; label: string } | "hidden" | null;
};

export function contactText(contact: AgendaCardItem["contact"]): string | null {
  if (!contact) return null;
  return contact === "hidden" ? "Contacto vinculado (sin acceso)" : contact.label;
}

/** Compact chip for calendar grids. */
export function AgendaChip({ item, wrap = false }: { item: AgendaCardItem; wrap?: boolean }) {
  return (
    <Link
      href={`/admin/agenda/${item.id}`}
      className={cn(
        "block rounded-md border px-1.5 py-1 text-xs leading-tight hover:brightness-95",
        !wrap && "truncate",
        TYPE_STYLES[item.type],
        item.status === "PROPOSED" && "border-dashed",
        (item.status === "CANCELLED" || item.status === "NO_SHOW") && "opacity-60 line-through"
      )}
      title={`${formatTime(item.startsAt)} ${item.title} · ${TYPE_LABELS[item.type]} · ${STATUS_LABELS[item.status]}`}
    >
      {wrap ? (
        <span className="line-clamp-3 break-words">
          <span className="font-semibold">{formatTime(item.startsAt)}</span> {item.title}
        </span>
      ) : (
        <>
          <span className="font-semibold">{formatTime(item.startsAt)}</span> {item.title}
        </>
      )}
    </Link>
  );
}

/** Full card for day and list views, and for contact / opportunity pages. */
export function AgendaCard({ item, showAssignee = true }: { item: AgendaCardItem; showAssignee?: boolean }) {
  const who = contactText(item.contact);
  return (
    <Link
      href={`/admin/agenda/${item.id}`}
      className={cn(
        "flex gap-3 rounded-xl border border-slate-200 bg-white p-3 transition hover:border-sky-300 hover:bg-sky-50/40 sm:p-4",
        item.status === "CANCELLED" && "opacity-70"
      )}
    >
      <div className="w-14 shrink-0 text-center">
        <p className="text-sm font-semibold text-slate-900">{formatTime(item.startsAt)}</p>
        <p className="text-xs text-slate-500">{formatTime(item.endsAt)}</p>
      </div>
      <div className="min-w-0 flex-1 space-y-1.5">
        <div className="flex flex-wrap items-center gap-1.5">
          <TypeBadge type={item.type} />
          <StatusBadge status={item.status} />
          <SyncBadge status={item.syncStatus} />
        </div>
        <p className={cn("break-words font-medium text-slate-900", item.status === "CANCELLED" && "line-through")}>{item.title}</p>
        <p className="break-words text-xs text-slate-500">
          {[who, item.location, showAssignee ? `Responsable: ${item.assigneeName}` : null].filter(Boolean).join(" · ")}
        </p>
      </div>
    </Link>
  );
}

export const RESULT_MESSAGES: Record<string, { ok: boolean; text: string }> = {
  CONNECTED: { ok: true, text: "Google Calendar conectado. Las citas confirmadas se copiarán al calendario «Opciones de Salud CRM»." },
  FREEBUSY_ENABLED: { ok: true, text: "Listo: el CRM podrá consultar si estás libre u ocupado, sin ver tus eventos." },
  CANCELLED: { ok: false, text: "Cancelaste la autorización en Google. No se conectó nada." },
  INVALID_STATE: { ok: false, text: "El intento de conexión venció o no corresponde a tu sesión. Volvé a intentarlo." },
  WRONG_DOMAIN: { ok: false, text: "Solo se pueden conectar cuentas de Google Workspace del dominio de Opciones de Salud." },
  UNVERIFIED_EMAIL: { ok: false, text: "La cuenta de Google no tiene el email verificado." },
  EMAIL_MISMATCH: { ok: false, text: "La cuenta de Google elegida no es la tuya. Iniciá sesión en Google con tu cuenta de Opciones de Salud." },
  ACCOUNT_TAKEN: { ok: false, text: "Esa cuenta de Google ya está conectada a otro usuario del CRM." },
  OTHER_ACCOUNT: { ok: false, text: "Ya tenés otra cuenta de Google conectada. Desconectala antes de usar una distinta." },
  MISSING_SCOPE: { ok: false, text: "No se otorgó el permiso necesario en Google. Volvé a conectar y aceptá el permiso solicitado." },
  NO_REFRESH_TOKEN: { ok: false, text: "Google no entregó un acceso permanente. Quitá el acceso a «Opciones de Salud CRM» en tu cuenta de Google y volvé a conectar." },
  NOT_CONNECTED: { ok: false, text: "Primero conectá tu cuenta de Google." },
  TOO_MANY_ATTEMPTS: { ok: false, text: "Demasiados intentos seguidos. Esperá unos minutos." },
  NOT_CONFIGURED: { ok: false, text: "Google Calendar todavía no está configurado en este servidor." },
  GOOGLE_ERROR: { ok: false, text: "Google no respondió correctamente. Reintentá en unos minutos." },
};
