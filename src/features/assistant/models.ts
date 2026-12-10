/**
 * Model routing — single economical model by default.
 * Optional separate classification/generation models later.
 * No GPT-5.4 flagship. No auto-escalation.
 */

import { env } from "@/lib/env";

export type AssistantModelRole = "classification" | "generation" | "extraction";

const BANNED_EXACT = new Set([
  "gpt-5.4",
  "gpt-5.4-pro",
  "o1",
  "o1-pro",
  "o3",
  "o3-pro",
]);

export function isBannedModel(modelId: string): boolean {
  const id = modelId.trim().toLowerCase();
  if (BANNED_EXACT.has(id)) return true;
  if (
    /^gpt-5\.4(?!-?(nano|mini))/.test(id) &&
    !id.includes("nano") &&
    !id.includes("mini")
  ) {
    return true;
  }
  return false;
}

export function assertModelAllowed(modelId: string): void {
  if (isBannedModel(modelId)) {
    throw new Error(
      `Model "${modelId}" is excluded from the Opciones de Salud Assistant (no GPT-5.4 flagship / no expensive escalation).`
    );
  }
}

export type ModelConfigInput = {
  defaultModel?: string;
  classificationModel?: string;
  generationModel?: string;
};

/**
 * MVP: one economical model for all roles unless overrides are set.
 * Candidate default: gpt-5-nano (not connected — mock provider ignores).
 */
export function resolveAssistantModel(
  role: AssistantModelRole,
  config?: ModelConfigInput
): string {
  const fallback =
    config?.defaultModel?.trim() ||
    process.env.AI_MODEL?.trim() ||
    env.AI_MODEL ||
    "gpt-5-nano";

  let model = fallback;
  if (role === "classification" || role === "extraction") {
    model =
      config?.classificationModel?.trim() ||
      process.env.AI_CLASSIFICATION_MODEL?.trim() ||
      fallback;
  } else if (role === "generation") {
    model =
      config?.generationModel?.trim() ||
      process.env.AI_GENERATION_MODEL?.trim() ||
      fallback;
  }

  assertModelAllowed(model);
  return model;
}

/** Query difficulty must never change the model. */
export function selectModelForDifficulty(
  role: AssistantModelRole,
  _difficulty: "easy" | "hard" | "complex",
  config?: ModelConfigInput
): string {
  void _difficulty;
  return resolveAssistantModel(role, config);
}
