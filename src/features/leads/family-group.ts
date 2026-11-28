import { FAMILY_RELATIONS } from "@/db/enums";
import type { FamilyMember, FamilyRelation } from "@/types";

const MAX_MEMBERS = 12;
const MAX_AGE = 110;

function isRelation(value: unknown): value is FamilyRelation {
  return typeof value === "string" && (FAMILY_RELATIONS as readonly string[]).includes(value);
}

function toAge(value: unknown): number | null {
  if (value == null || value === "") return null;
  const n = typeof value === "number" ? value : Number(String(value).trim());
  if (!Number.isInteger(n) || n < 0 || n > MAX_AGE) return null;
  return n;
}

/**
 * Keeps only valid members, at most one TITULAR (the first) and one CONYUGE,
 * titular first. Unknown relations become OTRO. Never throws.
 */
export function normalizeFamilyGroup(input: unknown): FamilyMember[] {
  if (!Array.isArray(input)) return [];
  const out: FamilyMember[] = [];
  let hasTitular = false;
  let hasSpouse = false;
  for (const raw of input.slice(0, MAX_MEMBERS * 2)) {
    if (!raw || typeof raw !== "object") continue;
    const r = raw as Record<string, unknown>;
    let relation: FamilyRelation = isRelation(r.relation) ? r.relation : "OTRO";
    const age = toAge(r.age);
    const name = typeof r.name === "string" && r.name.trim() ? r.name.trim().slice(0, 80) : null;
    if (age == null && !name && !isRelation(r.relation)) continue;
    if (relation === "TITULAR") {
      if (hasTitular) relation = "OTRO";
      hasTitular = true;
    }
    if (relation === "CONYUGE") {
      if (hasSpouse) relation = "OTRO";
      hasSpouse = true;
    }
    out.push({ relation, age, ...(name ? { name } : {}) });
    if (out.length >= MAX_MEMBERS) break;
  }
  return out.sort((a, b) => (a.relation === "TITULAR" ? -1 : b.relation === "TITULAR" ? 1 : 0));
}

/**
 * Reads `family_relation_N` / `family_age_N` / `family_name_N` fields from a
 * form submission (N = 0..11).
 */
export function familyGroupFromFormData(formData: FormData): FamilyMember[] {
  const rows: Record<string, unknown>[] = [];
  for (let i = 0; i < MAX_MEMBERS; i++) {
    const relation = formData.get(`family_relation_${i}`);
    const age = formData.get(`family_age_${i}`);
    const name = formData.get(`family_name_${i}`);
    if (relation == null && age == null && name == null) continue;
    rows.push({ relation, age, name });
  }
  return normalizeFamilyGroup(rows);
}

/** "Titular 42 · Cónyuge 40 · 2 hijos (8, 5)" — compact, for lists and the AI. */
export function summarizeFamilyGroup(members: readonly FamilyMember[]): string {
  if (members.length === 0) return "";
  const parts: string[] = [];
  const titular = members.find((m) => m.relation === "TITULAR");
  const spouse = members.find((m) => m.relation === "CONYUGE");
  const kids = members.filter((m) => m.relation === "HIJO");
  const others = members.filter((m) => m.relation === "OTRO");
  const age = (m: FamilyMember) => (m.age == null ? "s/e" : String(m.age));
  if (titular) parts.push(`Titular ${age(titular)}`);
  if (spouse) parts.push(`Cónyuge ${age(spouse)}`);
  if (kids.length) parts.push(`${kids.length} ${kids.length === 1 ? "hijo" : "hijos"} (${kids.map(age).join(", ")})`);
  if (others.length) parts.push(`${others.length} otro${others.length === 1 ? "" : "s"} (${others.map(age).join(", ")})`);
  return parts.join(" · ");
}

export function familyGroupSize(members: readonly FamilyMember[]): number {
  return members.length;
}

/**
 * Ages as told by the client → family group. First person is the titular, the
 * first other adult the spouse, minors are children.
 */
export function familyFromAges(ages: readonly number[]): FamilyMember[] {
  let spouse = false;
  return normalizeFamilyGroup(
    ages.map((age, i) => {
      if (i === 0) return { relation: "TITULAR", age };
      if (age < 18) return { relation: "HIJO", age };
      if (!spouse) {
        spouse = true;
        return { relation: "CONYUGE", age };
      }
      return { relation: "OTRO", age };
    })
  );
}
