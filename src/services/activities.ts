import { and, eq, isNull } from "drizzle-orm";

import { activities, leads } from "@/db/schema";
import type { DbClient } from "@/db";

export interface LogActivityInput {
  organizationId: string;
  type: string;
  leadId?: string | null;
  contactId?: string | null;
  actorUserId?: string | null;
  description?: string | null;
  metadata?: Record<string, unknown>;
}

export interface LogActivityResult {
  activityId: string;
}

/** Activity types that count as the seller working the opportunity (tiempo de gestión). */
export const HUMAN_ACTION_TYPES = new Set([
  "stage_changed",
  "note_created",
  "task_completed",
  "message_sent",
  "email_sent",
  "whatsapp_template_sent",
  "quote_updated",
]);

/**
 * Persists a timeline activity entry for a lead or contact.
 * The first human action on an opportunity also stamps leads.first_action_at.
 */
export async function logActivity(
  db: DbClient,
  input: LogActivityInput
): Promise<LogActivityResult> {
  const [row] = await db
    .insert(activities)
    .values({
      organizationId: input.organizationId,
      leadId: input.leadId ?? null,
      contactId: input.contactId ?? null,
      actorUserId: input.actorUserId ?? null,
      type: input.type,
      description: input.description ?? null,
      metadata: input.metadata ?? {},
    })
    .returning({ id: activities.id });

  if (input.leadId && input.actorUserId && HUMAN_ACTION_TYPES.has(input.type)) {
    await db
      .update(leads)
      .set({ firstActionAt: new Date() })
      .where(and(eq(leads.id, input.leadId), eq(leads.organizationId, input.organizationId), isNull(leads.firstActionAt)));
  }

  return { activityId: row.id };
}
