/**
 * Dashboard period helpers — business-timezone calendar bounds.
 * Default org timezone: America/Argentina/Buenos_Aires.
 */

export const DASHBOARD_PERIODS = ["today", "7d", "30d", "month", "prevMonth"] as const;
export type DashboardPeriod = (typeof DASHBOARD_PERIODS)[number];

export const DEFAULT_DASHBOARD_PERIOD: DashboardPeriod = "7d";

export const DASHBOARD_PERIOD_LABELS: Record<DashboardPeriod, string> = {
  today: "Hoy",
  "7d": "7 días",
  "30d": "30 días",
  month: "Este mes",
  prevMonth: "Mes anterior",
};

/** Longer labels for KPI subtitles / summary. */
export const DASHBOARD_PERIOD_CONTEXT: Record<DashboardPeriod, string> = {
  today: "Hoy",
  "7d": "Últimos 7 días",
  "30d": "Últimos 30 días",
  month: "Este mes",
  prevMonth: "Mes anterior",
};

export interface DashboardDateRange {
  period: DashboardPeriod;
  /** Inclusive start (local midnight as UTC instant). */
  start: Date;
  /** Exclusive-ish end (= now). Filters use createdAt >= start AND createdAt <= end. */
  end: Date;
  timeZone: string;
  label: string;
  contextLabel: string;
}

export function parseDashboardPeriod(
  value: string | string[] | undefined | null
): DashboardPeriod {
  const raw = Array.isArray(value) ? value[0] : value;
  if (raw && (DASHBOARD_PERIODS as readonly string[]).includes(raw)) {
    return raw as DashboardPeriod;
  }
  return DEFAULT_DASHBOARD_PERIOD;
}

type ZonedParts = {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
};

function getZonedParts(date: Date, timeZone: string): ZonedParts {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(date);

  const get = (type: Intl.DateTimeFormatPartTypes) =>
    Number(parts.find((p) => p.type === type)?.value);

  return {
    year: get("year"),
    month: get("month"),
    day: get("day"),
    hour: get("hour"),
    minute: get("minute"),
    second: get("second"),
  };
}

/** Calendar Y-M-D for an instant in a given IANA timezone. */
export function getZonedYmd(
  date: Date,
  timeZone: string
): { year: number; month: number; day: number } {
  const p = getZonedParts(date, timeZone);
  return { year: p.year, month: p.month, day: p.day };
}

/**
 * UTC instant for local midnight (00:00:00.000) on Y-M-D in `timeZone`.
 */
export function zonedLocalMidnight(
  year: number,
  month: number,
  day: number,
  timeZone: string
): Date {
  // Noon UTC on that civil date is usually the same calendar day in AR / most zones.
  let guess = Date.UTC(year, month - 1, day, 12, 0, 0);

  for (let i = 0; i < 4; i++) {
    const local = getZonedParts(new Date(guess), timeZone);
    const localAsUtc = Date.UTC(
      local.year,
      local.month - 1,
      local.day,
      local.hour,
      local.minute,
      local.second
    );
    const offset = localAsUtc - guess;
    const targetLocalAsUtc = Date.UTC(year, month - 1, day, 0, 0, 0);
    guess = targetLocalAsUtc - offset;
  }

  // Verify; nudge by hours if DST edge left us on the wrong day.
  for (let i = 0; i < 28; i++) {
    const local = getZonedParts(new Date(guess), timeZone);
    if (
      local.year === year &&
      local.month === month &&
      local.day === day &&
      local.hour === 0 &&
      local.minute === 0 &&
      local.second === 0
    ) {
      return new Date(guess);
    }
    if (
      local.year === year &&
      local.month === month &&
      local.day === day
    ) {
      guess -= (local.hour * 3600 + local.minute * 60 + local.second) * 1000;
      continue;
    }
    const localDay = Date.UTC(local.year, local.month - 1, local.day);
    const targetDay = Date.UTC(year, month - 1, day);
    guess += targetDay < localDay ? -3_600_000 : 3_600_000;
  }

  return new Date(guess);
}

function addCalendarDays(
  year: number,
  month: number,
  day: number,
  delta: number
): { year: number; month: number; day: number } {
  const utc = new Date(Date.UTC(year, month - 1, day + delta));
  return {
    year: utc.getUTCFullYear(),
    month: utc.getUTCMonth() + 1,
    day: utc.getUTCDate(),
  };
}

/**
 * Resolve dashboard range for a period in the business timezone.
 *
 * - today: local midnight → now
 * - 7d: (today - 6 calendar days) local midnight → now
 * - 30d: (today - 29 calendar days) local midnight → now
 * - month: 1st of current month local midnight → now
 */
export function getDashboardDateRange(
  periodInput: string | string[] | undefined | null,
  timeZone = "America/Argentina/Buenos_Aires",
  now = new Date()
): DashboardDateRange {
  const period = parseDashboardPeriod(periodInput);
  const today = getZonedYmd(now, timeZone);

  let startYmd = today;
  if (period === "7d") {
    startYmd = addCalendarDays(today.year, today.month, today.day, -6);
  } else if (period === "30d") {
    startYmd = addCalendarDays(today.year, today.month, today.day, -29);
  } else if (period === "month") {
    startYmd = { year: today.year, month: today.month, day: 1 };
  } else if (period === "prevMonth") {
    startYmd =
      today.month === 1
        ? { year: today.year - 1, month: 12, day: 1 }
        : { year: today.year, month: today.month - 1, day: 1 };
  }

  const start = zonedLocalMidnight(
    startYmd.year,
    startYmd.month,
    startYmd.day,
    timeZone
  );

  const end =
    period === "prevMonth"
      ? new Date(zonedLocalMidnight(today.year, today.month, 1, timeZone).getTime() - 1)
      : now;

  return {
    period,
    start,
    end,
    timeZone,
    label: DASHBOARD_PERIOD_LABELS[period],
    contextLabel: DASHBOARD_PERIOD_CONTEXT[period],
  };
}
