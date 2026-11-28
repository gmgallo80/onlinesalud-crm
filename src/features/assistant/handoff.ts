/**
 * Human handoff — needsHuman + reason + priority + block auto-reply.
 */

export type HandoffPriority = "LOW" | "MEDIUM" | "HIGH" | "URGENT";

export type HandoffPlan = {
  needsHuman: true;
  reason: string;
  priority: HandoffPriority;
  autoReplyBlocked: true;
  createTask: boolean;
  taskTitle: string;
  activityType: "needs_human";
  activityDescription: string;
};

export function buildHandoffPlan(input: {
  reason: string;
  priority?: HandoffPriority;
  createTask?: boolean;
}): HandoffPlan {
  const priority = input.priority ?? "HIGH";
  return {
    needsHuman: true,
    reason: input.reason,
    priority,
    autoReplyBlocked: true,
    createTask: input.createTask !== false,
    taskTitle: "Requiere revisión humana",
    activityType: "needs_human",
    activityDescription: input.reason,
  };
}

export function handoffPriorityFromSkipReason(
  skipReason: string | undefined
): HandoffPriority {
  switch (skipReason) {
    case "UNSUPPORTED_DOCUMENT":
    case "UNSUPPORTED_AUDIO":
    case "HUMAN_REQUIRED":
      return "HIGH";
    case "UNSUPPORTED_IMAGE":
    case "UNSUPPORTED_VIDEO":
      return "MEDIUM";
    default:
      return "MEDIUM";
  }
}
