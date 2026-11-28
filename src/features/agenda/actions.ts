"use server";

import { revalidatePath } from "next/cache";

import { db, isDbConfigured } from "@/db";
import { requireAuth } from "@/lib/auth/require-auth";
import { logger } from "@/lib/logger";
import {
  changeAppointmentStatus,
  createAppointment,
  isAgendaUserError,
  recordAppointmentOutcome,
  retryAppointmentSync,
  updateAppointment,
} from "@/services/agenda";
import { checkAvailability, type GoogleAvailability } from "@/services/agenda-queries";
import { pushAppointmentNow } from "@/services/calendar-worker";
import { ContactAccessError, contactViewer } from "@/services/contact-workspace";
import { googleDepsFromEnv } from "@/services/google-access";
import {
  CalendarConnectionError,
  disableFreeBusySharing,
  disconnectGoogle,
  recreateCrmCalendar,
} from "@/services/google-calendar-connection";

export type ActionResult = { ok: true; id?: string } | { ok: false; error: string };

async function actor() {
  return contactViewer(await requireAuth());
}

function fail(err: unknown, fallback: string): ActionResult {
  if (isAgendaUserError(err)) return { ok: false, error: err.message };
  if (err instanceof ContactAccessError) return { ok: false, error: "No tenés acceso a ese contacto." };
  logger.error("agenda.action_failed", { error: err instanceof Error ? err.name : "unknown" });
  return { ok: false, error: fallback };
}

function refresh(id?: string) {
  revalidatePath("/admin/agenda");
  if (id) revalidatePath(`/admin/agenda/${id}`);
  revalidatePath("/admin/contacts/[id]", "page");
  revalidatePath("/admin/leads/[id]", "page");
}

/** Saving never sends invitations or messages; Google only mirrors confirmed appointments. */
export async function saveAppointment(input: Record<string, unknown>): Promise<ActionResult> {
  if (!isDbConfigured()) return { ok: false, error: "Base de datos no disponible." };
  try {
    const viewer = await actor();
    let id: string;
    if (typeof input.id === "string" && input.id) {
      id = input.id;
      await updateAppointment(viewer, id, input);
    } else {
      id = (await createAppointment(viewer, input)).id;
    }
    await pushAppointmentNow(db, googleDepsFromEnv(), id);
    refresh(id);
    return { ok: true, id };
  } catch (err) {
    return fail(err, "No se pudo guardar la cita. Podés reintentar sin duplicarla.");
  }
}

export async function setAppointmentStatus(input: { id: string; status: string; version: number }): Promise<ActionResult> {
  if (!isDbConfigured()) return { ok: false, error: "Base de datos no disponible." };
  try {
    await changeAppointmentStatus(await actor(), input.id, input);
    await pushAppointmentNow(db, googleDepsFromEnv(), input.id);
    refresh(input.id);
    return { ok: true };
  } catch (err) {
    return fail(err, "No se pudo cambiar el estado.");
  }
}

export async function saveOutcome(input: { id: string; version: number; outcome: string; nextStep?: string }): Promise<ActionResult> {
  if (!isDbConfigured()) return { ok: false, error: "Base de datos no disponible." };
  try {
    await recordAppointmentOutcome(await actor(), input.id, input);
    refresh(input.id);
    return { ok: true };
  } catch (err) {
    return fail(err, "No se pudo guardar el resultado.");
  }
}

export async function retrySync(id: string): Promise<ActionResult> {
  if (!isDbConfigured()) return { ok: false, error: "Base de datos no disponible." };
  try {
    await retryAppointmentSync(await actor(), id);
    await pushAppointmentNow(db, googleDepsFromEnv(), id);
    refresh(id);
    return { ok: true };
  } catch (err) {
    return fail(err, "No se pudo reintentar la sincronización.");
  }
}

export type AvailabilityView = {
  ok: boolean;
  error?: string;
  google?: GoogleAvailability;
  overlaps?: { id: string; type: string; status: string; startsAt: string; endsAt: string }[];
};

export async function getAvailability(id: string): Promise<AvailabilityView> {
  if (!isDbConfigured()) return { ok: false, error: "Base de datos no disponible." };
  try {
    const r = await checkAvailability(await actor(), { appointmentId: id }, googleDepsFromEnv());
    return {
      ok: true,
      google: r.google,
      overlaps: r.crmOverlaps.map((o) => ({ ...o, startsAt: o.startsAt.toISOString(), endsAt: o.endsAt.toISOString() })),
    };
  } catch (err) {
    const r = fail(err, "No pudimos consultar la disponibilidad.");
    return { ok: false, error: r.ok ? undefined : r.error };
  }
}

export async function disconnectCalendar(): Promise<ActionResult> {
  try {
    await disconnectGoogle(db, await actor(), googleDepsFromEnv());
    refresh();
    revalidatePath("/admin/agenda/google");
    return { ok: true };
  } catch (err) {
    return fail(err, "No se pudo desconectar. Reintentá.");
  }
}

export async function recreateCalendar(): Promise<ActionResult> {
  const deps = googleDepsFromEnv();
  if (!deps) return { ok: false, error: "Google Calendar no está configurado en este servidor." };
  try {
    const result = await recreateCrmCalendar(db, await actor(), deps);
    revalidatePath("/admin/agenda/google");
    return result === "OK" ? { ok: true } : { ok: false, error: "No se pudo crear el calendario." };
  } catch (err) {
    if (err instanceof CalendarConnectionError) return { ok: false, error: "Primero reconectá tu cuenta de Google." };
    return fail(err, "Google no respondió. Reintentá en unos minutos.");
  }
}

export async function stopSharingAvailability(): Promise<ActionResult> {
  try {
    await disableFreeBusySharing(db, await actor());
    revalidatePath("/admin/agenda/google");
    return { ok: true };
  } catch (err) {
    return fail(err, "No se pudo actualizar.");
  }
}

