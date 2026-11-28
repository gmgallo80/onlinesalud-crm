import { NextResponse } from "next/server";
import { isDbConfigured, db } from "@/db";
import { sql } from "drizzle-orm";

export const dynamic = "force-dynamic";

export async function GET() {
  const checks: Record<string, "ok" | "error" | "skipped"> = {
    application: "ok",
    database: "skipped",
  };

  if (isDbConfigured()) {
    try {
      await db.execute(sql`select 1`);
      checks.database = "ok";
    } catch {
      checks.database = "error";
    }
  }

  const healthy = checks.application === "ok" && checks.database !== "error";
  return NextResponse.json(
    {
      status: healthy ? "ok" : "degraded",
      checks,
      timestamp: new Date().toISOString(),
    },
    { status: healthy ? 200 : 503 }
  );
}
