/**
 * Validate untrusted SimulationSessionState from the client.
 * organizationId is NEVER accepted from the client — derived from auth.
 */

import type { AwaitingField } from "@/features/assistant/awaiting-field";
import type { AssistantMessageType } from "@/features/assistant/types";

import {
  emptySimulationSession,
  type SimulationSessionState,
  type SimulationSessionTurn,
} from "./types";

const MAX_HISTORY_TURNS = 40;
const MAX_MESSAGE_CHARS = 4_000;
const MAX_TEXT_INPUT_CHARS = 4_000;

const AWAITING_FIELDS = new Set<string>([
  "ages",
  "incomeType",
  "zone",
  "providerInterest",
  "timeframe",
]);

const MESSAGE_TYPES = new Set<string>([
  "text",
  "image",
  "document",
  "audio",
  "video",
  "sticker",
  "location",
  "contacts",
  "interactive",
  "button",
  "reaction",
  "unsupported",
  "unknown",
]);

export type ValidatedSimulationInput = {
  messageType: AssistantMessageType;
  text: string;
  session: SimulationSessionState;
};

export type SimulationInputValidationError = {
  ok: false;
  error: string;
};

export type SimulationInputValidationOk = {
  ok: true;
  value: ValidatedSimulationInput;
};

function truncate(s: string, max: number): string {
  if (s.length <= max) return s;
  return s.slice(0, max);
}

function sanitizeTurn(raw: unknown): SimulationSessionTurn | null {
  if (!raw || typeof raw !== "object") return null;
  const t = raw as Record<string, unknown>;
  const role = t.role === "assistant" ? "assistant" : t.role === "user" ? "user" : null;
  if (!role) return null;
  if (typeof t.content !== "string") return null;
  const content = truncate(t.content, MAX_MESSAGE_CHARS);
  let messageType: string | undefined;
  if (typeof t.messageType === "string" && MESSAGE_TYPES.has(t.messageType)) {
    messageType = t.messageType;
  }
  return { role, content, messageType };
}

/**
 * Parse client session payload — reject oversized / invalid structures.
 */
export function parseSimulationSession(
  raw: unknown
): SimulationSessionState {
  if (raw == null) return emptySimulationSession();
  if (typeof raw !== "object") return emptySimulationSession();

  const obj = raw as Record<string, unknown>;

  // Reject client-supplied organizationId if present (ignore; never trust).
  void obj.organizationId;

  const historyRaw = Array.isArray(obj.history) ? obj.history : [];
  const history: SimulationSessionTurn[] = [];
  for (const item of historyRaw.slice(0, MAX_HISTORY_TURNS)) {
    const turn = sanitizeTurn(item);
    if (turn) history.push(turn);
  }

  let awaitingField: string | null = null;
  if (typeof obj.awaitingField === "string" && AWAITING_FIELDS.has(obj.awaitingField)) {
    awaitingField = obj.awaitingField as AwaitingField;
  } else if (obj.awaitingField == null) {
    awaitingField = null;
  }

  const extracted: Record<string, unknown> = {};
  if (obj.extracted && typeof obj.extracted === "object" && !Array.isArray(obj.extracted)) {
    const src = obj.extracted as Record<string, unknown>;
    const keys = Object.keys(src).slice(0, 32);
    for (const k of keys) {
      const v = src[k];
      if (
        v === null ||
        typeof v === "string" ||
        typeof v === "number" ||
        typeof v === "boolean"
      ) {
        if (typeof v === "string") {
          extracted[k] = truncate(v, 500);
        } else {
          extracted[k] = v;
        }
      }
    }
  }

  let priorOutOfScopeCount = 0;
  if (typeof obj.priorOutOfScopeCount === "number" && Number.isFinite(obj.priorOutOfScopeCount)) {
    priorOutOfScopeCount = Math.max(0, Math.min(20, Math.floor(obj.priorOutOfScopeCount)));
  }

  const fieldConfidence: Record<string, number> = {};
  if (
    obj.fieldConfidence &&
    typeof obj.fieldConfidence === "object" &&
    !Array.isArray(obj.fieldConfidence)
  ) {
    const src = obj.fieldConfidence as Record<string, unknown>;
    for (const k of Object.keys(src).slice(0, 32)) {
      const v = src[k];
      if (typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= 1) {
        fieldConfidence[k] = v;
      }
    }
  }

  return {
    history,
    awaitingField,
    priorOutOfScopeCount,
    extracted,
    fieldConfidence,
  };
}

export function validateSimulationActionInput(input: {
  messageType?: unknown;
  text?: unknown;
  session?: unknown;
}): SimulationInputValidationOk | SimulationInputValidationError {
  const messageType =
    typeof input.messageType === "string" && MESSAGE_TYPES.has(input.messageType)
      ? (input.messageType as AssistantMessageType)
      : null;
  if (!messageType) {
    return { ok: false, error: "Tipo de mensaje inválido" };
  }

  let text = typeof input.text === "string" ? input.text : "";
  if (text.length > MAX_TEXT_INPUT_CHARS) {
    text = text.slice(0, MAX_TEXT_INPUT_CHARS);
  }

  const session = parseSimulationSession(input.session);
  return {
    ok: true,
    value: { messageType, text, session },
  };
}

export const SIMULATION_INPUT_LIMITS = {
  MAX_HISTORY_TURNS,
  MAX_MESSAGE_CHARS,
  MAX_TEXT_INPUT_CHARS,
} as const;
