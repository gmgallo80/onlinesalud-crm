/**
 * Message Type Guard — only TEXT may enter the LLM pipeline.
 * Never downloads media for AI / OCR / vision / STT.
 */

import type {
  AssistantMessageType,
  AssistantSkipReason,
  InboundAssistantMessage,
} from "./types";
import type { DeterministicReplyCatalog } from "./deterministic-replies";

export type UnsupportedReplyKey = Extract<
  keyof DeterministicReplyCatalog,
  | "image"
  | "document"
  | "audio"
  | "video"
  | "sticker"
  | "location"
  | "contacts"
  | "unsupportedMedia"
  | "empty"
>;

export type MessageTypeGuardResult =
  | {
      supportedForLlm: true;
      type: "text";
      text: string;
    }
  | {
      supportedForLlm: false;
      type: AssistantMessageType;
      skipReason: AssistantSkipReason;
      deterministicReplyKey: UnsupportedReplyKey;
      needsHuman: boolean;
      createTask: boolean;
      /** Audit-only metadata — never pass to LLM. */
      auditMetadata: {
        type: AssistantMessageType;
        mediaId?: string | null;
        textLength: number;
      };
    };

const MEDIA_MAP: Partial<
  Record<
    AssistantMessageType,
    {
      skipReason: AssistantSkipReason;
      replyKey: UnsupportedReplyKey;
      needsHuman: boolean;
      createTask: boolean;
    }
  >
> = {
  image: {
    skipReason: "UNSUPPORTED_IMAGE",
    replyKey: "image",
    needsHuman: true,
    createTask: true,
  },
  sticker: {
    skipReason: "UNSUPPORTED_STICKER",
    replyKey: "sticker",
    needsHuman: true,
    createTask: true,
  },
  document: {
    skipReason: "UNSUPPORTED_DOCUMENT",
    replyKey: "document",
    needsHuman: true,
    createTask: true,
  },
  audio: {
    skipReason: "UNSUPPORTED_AUDIO",
    replyKey: "audio",
    needsHuman: true,
    createTask: true,
  },
  video: {
    skipReason: "UNSUPPORTED_VIDEO",
    replyKey: "video",
    needsHuman: true,
    createTask: true,
  },
  location: {
    skipReason: "UNSUPPORTED_LOCATION",
    replyKey: "location",
    needsHuman: true,
    createTask: false,
  },
  contacts: {
    skipReason: "UNSUPPORTED_CONTACTS",
    replyKey: "contacts",
    needsHuman: true,
    createTask: false,
  },
  unsupported: {
    skipReason: "UNSUPPORTED_MEDIA",
    replyKey: "unsupportedMedia",
    needsHuman: true,
    createTask: false,
  },
  unknown: {
    skipReason: "UNSUPPORTED_MEDIA",
    replyKey: "unsupportedMedia",
    needsHuman: true,
    createTask: false,
  },
  interactive: {
    skipReason: "UNSUPPORTED_MEDIA",
    replyKey: "unsupportedMedia",
    needsHuman: true,
    createTask: true,
  },
  button: {
    skipReason: "UNSUPPORTED_MEDIA",
    replyKey: "unsupportedMedia",
    needsHuman: true,
    createTask: true,
  },
  reaction: {
    skipReason: "UNSUPPORTED_MEDIA",
    replyKey: "unsupportedMedia",
    needsHuman: false,
    createTask: false,
  },
};

export function inspectMessageType(
  message: InboundAssistantMessage
): MessageTypeGuardResult {
  const type = message.type ?? "unknown";
  const text = (message.text ?? "").trim();

  const auditMetadata = {
    type,
    mediaId: message.mediaId ?? null,
    textLength: text.length,
  };

  if (type === "text") {
    if (!text) {
      return {
        supportedForLlm: false,
        type: "text",
        skipReason: "EMPTY_MESSAGE",
        deterministicReplyKey: "empty",
        needsHuman: false,
        createTask: false,
        auditMetadata,
      };
    }
    return { supportedForLlm: true, type: "text", text };
  }

  const mapped = MEDIA_MAP[type];
  if (mapped) {
    return {
      supportedForLlm: false,
      type,
      skipReason: mapped.skipReason,
      deterministicReplyKey: mapped.replyKey,
      needsHuman: mapped.needsHuman,
      createTask: mapped.createTask,
      auditMetadata,
    };
  }

  return {
    supportedForLlm: false,
    type,
    skipReason: "UNSUPPORTED_MEDIA",
    deterministicReplyKey: "unsupportedMedia",
    needsHuman: true,
    createTask: false,
    auditMetadata,
  };
}
