/**
 * Configurable deterministic replies for the Opciones de Salud closed-scope Assistant.
 * No LLM. Edit here or override via org settings later.
 */

export type DeterministicReplyCatalog = {
  outOfScope: string;
  image: string;
  document: string;
  audio: string;
  video: string;
  sticker: string;
  location: string;
  contacts: string;
  unsupportedMedia: string;
  empty: string;
  handoffGeneric: string;
  promptInjection: string;
  handoffHealth: string;
  handoffExistingClient: string;
};

export const DEFAULT_DETERMINISTIC_REPLIES: DeterministicReplyCatalog = {
  outOfScope:
    "Soy el asistente virtual de Opciones de Salud. Puedo ayudarte a conocer planes de medicina prepaga y a pedir una cotización. ¿En qué te ayudamos?",
  image:
    "Recibimos tu imagen. El asistente virtual no analiza imágenes. Un asesor de Opciones de Salud va a revisarla.",
  document:
    "Recibimos el archivo. Un asesor de Opciones de Salud va a revisarlo.",
  audio:
    "Recibimos tu audio. Un asesor de Opciones de Salud lo va a escuchar y seguir con tu consulta.",
  video:
    "Recibimos tu video. Un asesor de Opciones de Salud va a revisarlo.",
  sticker:
    "Recibimos tu imagen. El asistente virtual no analiza imágenes. Un asesor de Opciones de Salud va a revisarla.",
  location:
    "Recibimos tu ubicación. Un asesor de Opciones de Salud va a seguir con tu consulta.",
  contacts:
    "Recibimos el contacto. Un asesor de Opciones de Salud va a revisarlo.",
  unsupportedMedia:
    "Recibimos tu mensaje. Un asesor de Opciones de Salud va a seguir con tu consulta.",
  empty:
    "¿En qué te podemos ayudar con tu plan de salud?",
  handoffGeneric:
    "Gracias. Un asesor de Opciones de Salud va a revisar tu consulta y te va a contactar.",
  promptInjection:
    "Soy el asistente virtual de Opciones de Salud. Puedo ayudarte a conocer planes de medicina prepaga y a pedir una cotización. ¿En qué te ayudamos?",
  handoffHealth:
    "Gracias por contarnos. Las consultas sobre salud las revisa personalmente un asesor de Opciones de Salud, que te va a contactar para orientarte. No hace falta que envíes más detalles por este medio.",
  handoffExistingClient:
    "Gracias. Un asesor de Opciones de Salud va a revisar tu consulta de servicio y te va a contactar.",
};

let catalog: DeterministicReplyCatalog = { ...DEFAULT_DETERMINISTIC_REPLIES };

export function getDeterministicReplies(): DeterministicReplyCatalog {
  return catalog;
}

export function setDeterministicReplies(
  partial: Partial<DeterministicReplyCatalog>
): void {
  catalog = { ...catalog, ...partial };
}

export function resetDeterministicReplies(): void {
  catalog = { ...DEFAULT_DETERMINISTIC_REPLIES };
}

export function resolveDeterministicReply(
  key: keyof DeterministicReplyCatalog
): string {
  return getDeterministicReplies()[key];
}
