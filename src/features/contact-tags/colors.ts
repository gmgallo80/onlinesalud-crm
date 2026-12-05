/** Fixed palette for contact tags (Tailwind needs literal class names). */
export const TAG_COLORS = {
  slate: { label: "Gris", chip: "border-slate-200 bg-slate-100 text-slate-700", dot: "bg-slate-400" },
  teal: { label: "Verde azulado", chip: "border-teal-200 bg-teal-50 text-teal-800", dot: "bg-teal-500" },
  green: { label: "Verde", chip: "border-emerald-200 bg-emerald-50 text-emerald-800", dot: "bg-emerald-500" },
  sky: { label: "Celeste", chip: "border-sky-200 bg-sky-50 text-sky-800", dot: "bg-sky-500" },
  violet: { label: "Violeta", chip: "border-violet-200 bg-violet-50 text-violet-800", dot: "bg-violet-500" },
  pink: { label: "Rosa", chip: "border-pink-200 bg-pink-50 text-pink-800", dot: "bg-pink-500" },
  amber: { label: "Amarillo", chip: "border-amber-200 bg-amber-50 text-amber-800", dot: "bg-amber-500" },
  red: { label: "Rojo", chip: "border-red-200 bg-red-50 text-red-800", dot: "bg-red-500" },
} as const;

export type TagColor = keyof typeof TAG_COLORS;
export const TAG_COLOR_KEYS = Object.keys(TAG_COLORS) as TagColor[];

export function normalizeTagColor(value: string | null | undefined): TagColor | null {
  return value && value in TAG_COLORS ? (value as TagColor) : null;
}

export function tagChipClass(color: string | null | undefined): string {
  return TAG_COLORS[normalizeTagColor(color) ?? "slate"].chip;
}
