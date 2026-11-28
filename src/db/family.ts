import type { FAMILY_RELATIONS } from "./enums";

export type FamilyRelation = (typeof FAMILY_RELATIONS)[number];

/** One person to be covered by the plan. Age in years at quote time. */
export type FamilyMember = {
  relation: FamilyRelation;
  age: number | null;
  name?: string | null;
};
