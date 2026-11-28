/**
 * Safe assistant simulator — side-effect-free vs CRM / WhatsApp.
 * Reuses runAssistantPipeline; never calls processInboundForAI / finalizeAssistantOutbound.
 */

export const EXECUTION_MODE_SIMULATION = "SIMULATION" as const;
export const EXECUTION_MODE_PRODUCTION = "PRODUCTION" as const;

export type ExecutionMode =
  | typeof EXECUTION_MODE_SIMULATION
  | typeof EXECUTION_MODE_PRODUCTION;

export class SimulationSideEffectError extends Error {
  readonly code = "SIMULATION_SIDE_EFFECT_FORBIDDEN";
  constructor(action: string) {
    super(`Simulation cannot perform side effect: ${action}`);
    this.name = "SimulationSideEffectError";
  }
}

export type SimulationSessionTurn = {
  role: "user" | "assistant";
  content: string;
  messageType?: string;
};

export type SimulationSessionState = {
  /** Ephemeral multiturn history — never a real conversation row. */
  history: SimulationSessionTurn[];
  awaitingField: string | null;
  priorOutOfScopeCount: number;
  /** Accumulated mock extraction across turns (display only). */
  extracted: Record<string, unknown>;
  /** Per-field confidence — mirrors productive mergeExtractionByConfidence. */
  fieldConfidence?: Record<string, number>;
};

export function emptySimulationSession(): SimulationSessionState {
  return {
    history: [],
    awaitingField: null,
    priorOutOfScopeCount: 0,
    extracted: {},
    fieldConfidence: {},
  };
}
