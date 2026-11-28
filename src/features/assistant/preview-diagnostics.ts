import { AIRequestError } from "@/integrations/ai/request-error";

export type PreviewStage = "GENERATE_REPLY" | "SAVE_RESULT";

export function previewFailure(error: unknown, stage: PreviewStage) {
  if (stage === "SAVE_RESULT") return { code: "AUDIT_WRITE_FAILED", message: "La respuesta se generó, pero no se pudo guardar el registro de la prueba." };
  if (error instanceof AIRequestError) {
    const messages = {
      AUTH: "OpenAI rechazó la clave configurada en el servidor.",
      PERMISSION: "La clave no tiene permiso para usar este modelo o Chat Completions.",
      QUOTA: "OpenAI informa que la cuenta no tiene cuota o saldo disponible para la API.",
      RATE_LIMIT: "OpenAI limitó temporalmente las consultas. Esperá un momento antes de reintentar.",
      MODEL_NOT_FOUND: "OpenAI no encuentra el modelo configurado o la cuenta no tiene acceso.",
      BAD_REQUEST: "OpenAI rechazó el formato de la solicitud. Hay que revisar la configuración de esta prueba.",
      UPSTREAM: "OpenAI no pudo procesar la solicitud en este momento.",
      NETWORK: "El servidor no pudo conectarse con OpenAI.",
      TIMEOUT: "OpenAI no respondió dentro del tiempo permitido.",
      TRUNCATED: "La respuesta del modelo superó el límite de longitud y quedó incompleta.",
      EMPTY: "OpenAI devolvió una respuesta sin texto.",
      REFUSAL: "El modelo no pudo responder esta consulta.",
    };
    return { code: `OPENAI_${error.code}`, message: messages[error.code], httpStatus: error.httpStatus };
  }
  return { code: "knowledge_preview_failed", message: "No se pudo obtener la respuesta. Hay que revisar el registro de esta prueba." };
}
