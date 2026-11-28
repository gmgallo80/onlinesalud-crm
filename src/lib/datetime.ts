/**
 * Display formatting for stored instants. Always uses an explicit time zone
 * (Buenos Aires by default) and assembles the text from numeric parts, so the
 * server render and the browser produce the same string regardless of the
 * process time zone or ICU locale data.
 */

export const APP_TIME_ZONE = "America/Argentina/Buenos_Aires";

export type DateInput = Date | string | number | null | undefined;

type Parts = {
  year: string;
  month: string;
  day: string;
  hour: string;
  minute: string;
  second: string;
};

const PART_TYPES = new Set<string>(["year", "month", "day", "hour", "minute", "second"]);

const formatters = new Map<string, Intl.DateTimeFormat>();

function formatterFor(timeZone: string): Intl.DateTimeFormat {
  let f = formatters.get(timeZone);
  if (!f) {
    f = new Intl.DateTimeFormat("en-US", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hourCycle: "h23",
      numberingSystem: "latn",
    });
    formatters.set(timeZone, f);
  }
  return f;
}

export function toValidDate(value: DateInput): Date | null {
  if (value == null || value === "") return null;
  const d = value instanceof Date ? value : new Date(value);
  return Number.isNaN(d.getTime()) ? null : d;
}

export function zonedParts(
  value: DateInput,
  timeZone: string = APP_TIME_ZONE
): Parts | null {
  const d = toValidDate(value);
  if (!d) return null;
  const out: Partial<Parts> = {};
  for (const p of formatterFor(timeZone).formatToParts(d)) {
    if (PART_TYPES.has(p.type)) out[p.type as keyof Parts] = p.value;
  }
  if (out.hour === "24") out.hour = "00";
  return out as Parts;
}

type FormatOptions = { timeZone?: string };

/** "02/10/2026, 00:00" (or "02/10/2026, 00:00:57" with `seconds`). "" if invalid. */
export function formatDateTime(
  value: DateInput,
  opts: FormatOptions & { seconds?: boolean } = {}
): string {
  const p = zonedParts(value, opts.timeZone);
  if (!p) return "";
  const time = opts.seconds
    ? `${p.hour}:${p.minute}:${p.second}`
    : `${p.hour}:${p.minute}`;
  return `${p.day}/${p.month}/${p.year}, ${time}`;
}

/** "02/10/2026". "" if invalid. */
export function formatDate(value: DateInput, opts: FormatOptions = {}): string {
  const p = zonedParts(value, opts.timeZone);
  return p ? `${p.day}/${p.month}/${p.year}` : "";
}

/** "00:00". "" if invalid. */
export function formatTime(value: DateInput, opts: FormatOptions = {}): string {
  const p = zonedParts(value, opts.timeZone);
  return p ? `${p.hour}:${p.minute}` : "";
}

/** "02/10". "" if invalid. */
export function formatDayMonth(value: DateInput, opts: FormatOptions = {}): string {
  const p = zonedParts(value, opts.timeZone);
  return p ? `${p.day}/${p.month}` : "";
}

const WEEKDAYS_ES = ["dom", "lun", "mar", "mié", "jue", "vie", "sáb"] as const;

/** "vie 02/10 · 00:00". "" if invalid. */
export function formatWeekdayDateTime(
  value: DateInput,
  opts: FormatOptions = {}
): string {
  const p = zonedParts(value, opts.timeZone);
  if (!p) return "";
  const weekday =
    WEEKDAYS_ES[new Date(Date.UTC(+p.year, +p.month - 1, +p.day)).getUTCDay()];
  return `${weekday} ${p.day}/${p.month} · ${p.hour}:${p.minute}`;
}

/** Same calendar day in `timeZone` (not in the process/browser zone). */
export function isSameZonedDay(
  a: DateInput,
  b: DateInput,
  timeZone: string = APP_TIME_ZONE
): boolean {
  const pa = zonedParts(a, timeZone);
  const pb = zonedParts(b, timeZone);
  return (
    !!pa &&
    !!pb &&
    pa.year === pb.year &&
    pa.month === pb.month &&
    pa.day === pb.day
  );
}

/** "2026-11-27" in the app time zone (for `date` columns). "" if invalid. */
export function formatDateKey(value: DateInput, timeZone: string = APP_TIME_ZONE): string {
  const p = zonedParts(value, timeZone);
  return p ? `${p.year}-${p.month}-${p.day}` : "";
}
