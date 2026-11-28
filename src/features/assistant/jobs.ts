/**
 * Durable DB-backed job queue — Plesk/Passenger compatible.
 * Worker claims with SKIP LOCKED semantics (implemented in SQL worker).
 */

export type BackgroundJobRecord = {
  id: string;
  type: string;
  payload: Record<string, unknown>;
  status: "PENDING" | "RUNNING" | "SUCCEEDED" | "FAILED" | "DEAD";
  attempts: number;
  maxAttempts: number;
  runAfter: Date;
};

export const ASSISTANT_JOB_PROCESS_INBOUND = "assistant.process_inbound";

export function nextBackoffMs(attempts: number): number {
  const base = 5_000;
  return Math.min(base * 2 ** Math.max(0, attempts - 1), 15 * 60_000);
}

export function shouldRetryJob(job: {
  attempts: number;
  maxAttempts: number;
}): boolean {
  return job.attempts < job.maxAttempts;
}

export function markJobFailurePlan(job: {
  attempts: number;
  maxAttempts: number;
}): { status: "PENDING" | "DEAD"; runAfter: Date } {
  const attempts = job.attempts + 1;
  if (attempts >= job.maxAttempts) {
    return { status: "DEAD", runAfter: new Date() };
  }
  return {
    status: "PENDING",
    runAfter: new Date(Date.now() + nextBackoffMs(attempts)),
  };
}
