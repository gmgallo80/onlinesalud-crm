/**
 * WhatsApp outbound barrier for simulation.
 *
 * HONEST STATUS (FASE simulador):
 * Primary safety is ARCHITECTURAL — `runAssistantSimulation` never calls
 * `processInboundForAI`, `finalizeAssistantOutbound`, or `getWhatsAppClient`.
 * The productive pipeline does not receive a WhatsApp client dependency, so
 * this barrier is NOT currently wired into the pipeline call graph.
 *
 * These helpers exist so that:
 * 1) Any future accidental wiring of outbound into simulation can inject
 *    `createForbiddenWhatsAppSend` and fail closed.
 * 2) Tests can prove the barrier throws when invoked.
 *
 * Do not present this as an active second line of defense until something
 * in the simulation path actually invokes it.
 */

import { SimulationSideEffectError } from "./types";

export type WhatsAppSendFn = (args: {
  to: string;
  body: string;
}) => Promise<unknown>;

/**
 * Drop-in replacement for wa.sendText — always fails closed.
 * Not currently injected into runAssistantPipeline (no outbound hook there).
 */
export function createForbiddenWhatsAppSend(
  label = "whatsapp.sendText"
): WhatsAppSendFn {
  return async () => {
    throw new SimulationSideEffectError(label);
  };
}

/**
 * Call before any accidental outbound path. Always throws in simulation.
 */
export function assertSimulationOutboundForbidden(
  action = "whatsapp_outbound"
): never {
  throw new SimulationSideEffectError(action);
}
