/**
 * Durable background job worker — run via Plesk cron / scheduled task:
 *   npm run jobs:worker
 *
 * Does NOT use Next.js after() or fire-and-forget from the HTTP request.
 */
import "dotenv/config";
import { config } from "dotenv";
config({ path: ".env.local" });

import { db, isDbConfigured } from "@/db";
import { runWorkerOnce } from "@/services/assistant-jobs";
import { logger } from "@/lib/logger";

async function main() {
  if (!isDbConfigured()) {
    console.error("DATABASE_URL required");
    process.exit(1);
  }

  const workerId = `worker_${process.pid}_${Date.now()}`;
  const max = Number(process.env.JOBS_WORKER_BATCH ?? "20");
  let processed = 0;

  for (let i = 0; i < max; i++) {
    const did = await runWorkerOnce(db, workerId);
    if (!did) break;
    processed += 1;
  }

  logger.info("jobs.worker.done", { workerId, processed });
  console.log(`Processed ${processed} job(s)`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
