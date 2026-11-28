import { and, eq, lte, sql } from "drizzle-orm";

import type { DbClient } from "@/db";
import { backgroundJobs } from "@/db/schema";
import {
  ASSISTANT_JOB_PROCESS_INBOUND,
  markJobFailurePlan,
} from "@/features/assistant/jobs";
import { processInboundForAI } from "@/services/ai-assistant";
import { logger } from "@/lib/logger";

export async function enqueueAssistantInboundJob(
  db: DbClient,
  payload: {
    organizationId: string;
    conversationId: string;
    contactId: string;
    leadId: string | null;
    inboundText: string;
    messageType: string;
    mediaId?: string | null;
  }
) {
  const [row] = await db
    .insert(backgroundJobs)
    .values({
      organizationId: payload.organizationId,
      type: ASSISTANT_JOB_PROCESS_INBOUND,
      payload,
      status: "PENDING",
      runAfter: new Date(),
    })
    .returning({ id: backgroundJobs.id });
  return row?.id ?? null;
}

/**
 * Claim next pending job. Uses SKIP LOCKED SQL for multi-worker safety.
 */
export async function claimNextBackgroundJob(
  db: DbClient,
  workerId: string
): Promise<{
  id: string;
  type: string;
  payload: Record<string, unknown>;
  attempts: number;
  maxAttempts: number;
} | null> {
  const now = new Date();
  const result = await db.execute(sql`
    UPDATE background_jobs AS j
    SET status = 'RUNNING',
        locked_at = ${now.toISOString()}::timestamptz,
        locked_by = ${workerId},
        attempts = j.attempts + 1,
        updated_at = ${now.toISOString()}::timestamptz
    WHERE j.id = (
      SELECT id FROM background_jobs
      WHERE status = 'PENDING' AND run_after <= ${now.toISOString()}::timestamptz
      ORDER BY run_after ASC
      FOR UPDATE SKIP LOCKED
      LIMIT 1
    )
    RETURNING j.id, j.type, j.payload, j.attempts, j.max_attempts
  `);

  const rows = Array.isArray(result)
    ? result
    : ((result as { rows?: unknown[] }).rows ?? []);
  const row = rows[0] as
    | {
        id: string;
        type: string;
        payload: Record<string, unknown>;
        attempts: number;
        max_attempts: number;
      }
    | undefined;
  if (!row) return null;
  return {
    id: row.id,
    type: row.type,
    payload: row.payload ?? {},
    attempts: Number(row.attempts),
    maxAttempts: Number(row.max_attempts),
  };
}

export async function completeBackgroundJob(db: DbClient, jobId: string) {
  await db
    .update(backgroundJobs)
    .set({
      status: "SUCCEEDED",
      lockedAt: null,
      lockedBy: null,
      updatedAt: new Date(),
    })
    .where(eq(backgroundJobs.id, jobId));
}

export async function failBackgroundJob(
  db: DbClient,
  job: { id: string; attempts: number; maxAttempts: number },
  error: string
) {
  const plan = markJobFailurePlan(job);
  await db
    .update(backgroundJobs)
    .set({
      status: plan.status,
      runAfter: plan.runAfter,
      lastError: error.slice(0, 1000),
      lockedAt: null,
      lockedBy: null,
      updatedAt: new Date(),
    })
    .where(eq(backgroundJobs.id, job.id));
}

export async function processAssistantInboundJob(
  db: DbClient,
  payload: Record<string, unknown>
) {
  await processInboundForAI(db, {
    organizationId: String(payload.organizationId),
    conversationId: String(payload.conversationId),
    contactId: String(payload.contactId),
    leadId: (payload.leadId as string | null) ?? null,
    inboundText: String(payload.inboundText ?? ""),
    messageType: (payload.messageType as "text") ?? "text",
    mediaId: (payload.mediaId as string | null) ?? null,
  });
}

export async function runWorkerOnce(db: DbClient, workerId: string) {
  const job = await claimNextBackgroundJob(db, workerId);
  if (!job) return false;

  const id = job.id;
  const type = job.type;
  const payload = job.payload;
  const attempts = job.attempts;
  const maxAttempts = job.maxAttempts;

  try {
    if (type === ASSISTANT_JOB_PROCESS_INBOUND) {
      await processAssistantInboundJob(db, payload);
    } else {
      throw new Error(`Unknown job type: ${type}`);
    }
    await completeBackgroundJob(db, id);
    return true;
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    logger.error("jobs.worker_failed", { jobId: id, error: msg });
    await failBackgroundJob(db, { id, attempts, maxAttempts }, msg);
    return true;
  }
}

/** List overdue pending (for health). */
export async function countPendingJobs(db: DbClient) {
  const rows = await db
    .select({ id: backgroundJobs.id })
    .from(backgroundJobs)
    .where(
      and(
        eq(backgroundJobs.status, "PENDING"),
        lte(backgroundJobs.runAfter, new Date())
      )
    );
  return rows.length;
}
