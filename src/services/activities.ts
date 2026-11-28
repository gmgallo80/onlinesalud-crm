import { activities } from "@/db/schema";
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

/**
 * Persists a timeline activity entry for a lead or contact.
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

  return { activityId: row.id };
}
