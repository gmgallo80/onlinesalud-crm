import { addDaysIso, isIsoDate, utcToZoned, weekdayIso, zonedToday, zonedToUtc } from "./domain";

export const VIEWS = ["mes", "semana", "dia", "lista"] as const;
export type AgendaView = (typeof VIEWS)[number];

export const VIEW_LABELS: Record<AgendaView, string> = { mes: "Mes", semana: "Semana", dia: "Día", lista: "Lista" };

const MONTHS = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
export const WEEKDAYS = ["lun", "mar", "mié", "jue", "vie", "sáb", "dom"];

export type ViewRange = { view: AgendaView; anchor: string; days: string[]; from: Date; to: Date; title: string; prev: string; next: string };

const mondayOf = (date: string) => addDaysIso(date, -((weekdayIso(date) + 6) % 7));

function dayLabel(date: string) {
  const [y, m, d] = date.split("-").map(Number);
  return `${WEEKDAYS[(weekdayIso(date) + 6) % 7]} ${d} de ${MONTHS[m - 1]} de ${y}`;
}

/** All boundaries are Buenos Aires midnights. */
export function viewRange(viewParam: string | undefined, dateParam: string | undefined, now: Date): ViewRange {
  const view: AgendaView = (VIEWS as readonly string[]).includes(viewParam ?? "") ? (viewParam as AgendaView) : "semana";
  const anchor = isIsoDate(dateParam) ? dateParam : zonedToday(now);
  let start: string;
  let count: number;
  let title: string;
  let prev: string;
  let next: string;
  if (view === "dia") {
    [start, count, title, prev, next] = [anchor, 1, dayLabel(anchor), addDaysIso(anchor, -1), addDaysIso(anchor, 1)];
  } else if (view === "semana") {
    start = mondayOf(anchor);
    count = 7;
    const end = addDaysIso(start, 6);
    const [, sm, sd] = start.split("-").map(Number);
    const [ey, em, ed] = end.split("-").map(Number);
    title = sm === em ? `${sd} al ${ed} de ${MONTHS[em - 1]} de ${ey}` : `${sd} de ${MONTHS[sm - 1]} al ${ed} de ${MONTHS[em - 1]} de ${ey}`;
    [prev, next] = [addDaysIso(anchor, -7), addDaysIso(anchor, 7)];
  } else if (view === "mes") {
    const [y, m] = anchor.split("-").map(Number);
    const first = `${y}-${String(m).padStart(2, "0")}-01`;
    start = mondayOf(first);
    count = 42;
    title = `${MONTHS[m - 1]} de ${y}`;
    const prevMonth = m === 1 ? `${y - 1}-12-01` : `${y}-${String(m - 1).padStart(2, "0")}-01`;
    const nextMonth = m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, "0")}-01`;
    [prev, next] = [prevMonth, nextMonth];
  } else {
    start = anchor;
    count = 30;
    title = `Próximos 30 días desde el ${dayLabel(anchor)}`;
    [prev, next] = [addDaysIso(anchor, -30), addDaysIso(anchor, 30)];
  }
  const days = Array.from({ length: count }, (_, i) => addDaysIso(start, i));
  return {
    view,
    anchor,
    days,
    from: zonedToUtc(days[0], "00:00")!,
    to: zonedToUtc(addDaysIso(days[days.length - 1], 1), "00:00")!,
    title,
    prev,
    next,
  };
}

export function groupByDay<T extends { startsAt: Date }>(items: T[]): Map<string, T[]> {
  const map = new Map<string, T[]>();
  for (const item of items) {
    const key = utcToZoned(item.startsAt).date;
    map.set(key, [...(map.get(key) ?? []), item]);
  }
  return map;
}

export function dayHeading(date: string): string {
  return dayLabel(date);
}
