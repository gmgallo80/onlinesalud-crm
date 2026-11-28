/**
 * Org assistant settings — AI_MODE, hours, budget, model, deterministic overrides.
 *
 * FAIL CLOSED: missing/invalid config ⇒ AI_MODE=OFF (never auto-reply).
 */

import { isNormalizedWhatsAppPhone, normalizePhone } from "@/lib/phone";

export type AiMode = "OFF" | "SUGGESTIONS" | "AUTO_AFTER_HOURS" | "TEST_ONLY";

export type AssistantOrgSettings = {
  aiMode: AiMode;
  /** One explicit recipient; all other contacts are excluded in TEST_ONLY. */
  testPhone?: string;
  businessHours: {
    timezone: string;
    days: Record<string, { start: string; end: string } | null>;
  };
  budget: {
    monthlyAiBudgetUsd: number;
    warningThresholdPercent: number;
    hardLimitEnabled: boolean;
  };
  models: {
    /** Single economical model for MVP (classification+extraction+generation). */
    defaultModel: string;
    classificationModel?: string;
    generationModel?: string;
  };
  deterministicReplies?: Partial<
    Record<
      | "outOfScope"
      | "image"
      | "document"
      | "audio"
      | "video"
      | "sticker"
      | "location"
      | "contacts"
      | "unsupportedMedia"
      | "empty"
      | "handoffGeneric"
      | "promptInjection"
      | "inventoryUnavailable",
      string
    >
  >;
};

/**
 * Safe defaults — AI never auto-replies until an org explicitly enables a mode.
 * AUTO_AFTER_HOURS is NEVER the implicit default.
 */
export const DEFAULT_ASSISTANT_ORG_SETTINGS: AssistantOrgSettings = {
  aiMode: "OFF",
  businessHours: {
    timezone: "America/Argentina/Buenos_Aires",
    days: {
      mon: { start: "09:00", end: "18:00" },
      tue: { start: "09:00", end: "18:00" },
      wed: { start: "09:00", end: "18:00" },
      thu: { start: "09:00", end: "18:00" },
      fri: { start: "09:00", end: "18:00" },
      sat: null,
      sun: null,
    },
  },
  budget: {
    monthlyAiBudgetUsd: 50,
    warningThresholdPercent: 80,
    hardLimitEnabled: true,
  },
  models: {
    // Candidate only — provider stays mock until authorized live connect.
    defaultModel: "gpt-5-nano",
  },
};

/**
 * Only explicit, known modes are accepted. Anything else ⇒ OFF (fail closed).
 * AUTO_AFTER_HOURS requires the string literally present in org settings.
 */
export function resolveEffectiveAiMode(raw: unknown): AiMode {
  if (raw === "OFF" || raw === "SUGGESTIONS" || raw === "AUTO_AFTER_HOURS" || raw === "TEST_ONLY") {
    return raw;
  }
  return "OFF";
}

export function parseAssistantOrgSettings(
  raw: Record<string, unknown> | null | undefined
): AssistantOrgSettings {
  const base = structuredClone(DEFAULT_ASSISTANT_ORG_SETTINGS);
  // Absence of settings ⇒ OFF (already in DEFAULT)
  if (!raw || typeof raw !== "object") return base;

  // Explicit only — invalid/missing aiMode stays OFF
  base.aiMode = resolveEffectiveAiMode(raw.aiMode);
  if (typeof raw.testPhone === "string" && isNormalizedWhatsAppPhone(raw.testPhone)) {
    base.testPhone = normalizePhone(raw.testPhone);
  }

  const hours = raw.businessHours as
    | AssistantOrgSettings["businessHours"]
    | undefined;
  if (hours?.timezone && hours.days) {
    base.businessHours = hours;
  }

  const budget = raw.budget as Partial<AssistantOrgSettings["budget"]> | undefined;
  if (budget) {
    if (typeof budget.monthlyAiBudgetUsd === "number") {
      base.budget.monthlyAiBudgetUsd = budget.monthlyAiBudgetUsd;
    }
    if (typeof budget.warningThresholdPercent === "number") {
      base.budget.warningThresholdPercent = budget.warningThresholdPercent;
    }
    if (typeof budget.hardLimitEnabled === "boolean") {
      base.budget.hardLimitEnabled = budget.hardLimitEnabled;
    }
  }

  const models = raw.models as Partial<AssistantOrgSettings["models"]> | undefined;
  if (models?.defaultModel) base.models.defaultModel = models.defaultModel;
  if (models?.classificationModel) {
    base.models.classificationModel = models.classificationModel;
  }
  if (models?.generationModel) {
    base.models.generationModel = models.generationModel;
  }

  if (raw.deterministicReplies && typeof raw.deterministicReplies === "object") {
    base.deterministicReplies =
      raw.deterministicReplies as AssistantOrgSettings["deterministicReplies"];
  }

  return base;
}

/**
 * Should the assistant send an automatic WhatsApp reply?
 * Suggestions mode never auto-sends. OFF never auto-sends.
 * Fail closed: unknown mode never auto-sends.
 */
export function shouldAutoSendWhatsApp(
  aiMode: AiMode,
  insideBusinessHours: boolean,
  verifiedTestRecipient = false
): boolean {
  if (aiMode === "OFF") return false;
  if (aiMode === "SUGGESTIONS") return false;
  if (aiMode === "AUTO_AFTER_HOURS") return !insideBusinessHours;
  if (aiMode === "TEST_ONLY") return verifiedTestRecipient;
  return false;
}

export function isAssistantTestRecipient(settings: Pick<AssistantOrgSettings, "aiMode" | "testPhone">, phone: string | null | undefined): boolean {
  return settings.aiMode === "TEST_ONLY" && Boolean(settings.testPhone && phone
    && isNormalizedWhatsAppPhone(settings.testPhone) && isNormalizedWhatsAppPhone(phone)
    && normalizePhone(settings.testPhone) === normalizePhone(phone));
}

/**
 * Should the assistant produce a suggestion for Inbox?
 * OFF never creates suggestions.
 */
export function shouldCreateSuggestion(
  aiMode: AiMode,
  insideBusinessHours: boolean
): boolean {
  if (aiMode === "OFF") return false;
  if (aiMode === "SUGGESTIONS") return true;
  // After hours auto may also leave a trail; inside hours → suggestion only
  if (aiMode === "AUTO_AFTER_HOURS") return insideBusinessHours;
  return false;
}
