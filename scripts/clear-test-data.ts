/**
 * Clear transactional TEST data for organization slug NEXT_PUBLIC_ORG_SLUG (default `onlinesalud`).
 *
 * Default: DRY-RUN (counts only, no writes).
 * Real delete requires: --execute
 *
 * Usage:
 *   npx tsx scripts/clear-test-data.ts
 *   npx tsx scripts/clear-test-data.ts --execute
 *
 * NEVER deletes: organizations, users, settings, campaigns / ads sync structure.
 * Does NOT touch Meta / WhatsApp Cloud API / env secrets.
 */
import "dotenv/config";
import { config } from "dotenv";
config({ path: ".env.local" });

import { count, eq, inArray } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import postgres from "postgres";

import * as schema from "../src/db/schema";

const ORG_SLUG = process.env.NEXT_PUBLIC_ORG_SLUG || "onlinesalud";
const EXECUTE = process.argv.includes("--execute");

type Db = PostgresJsDatabase<typeof schema>;

/** Delete order: children before parents (FK-safe). */
const CLEAR_STEPS: {
  table: string;
  count: (db: Db, orgId: string) => Promise<number>;
  delete: (db: Db, orgId: string) => Promise<number>;
}[] = [
  {
    table: "messages",
    count: async (db, orgId) => {
      const [r] = await db
        .select({ c: count() })
        .from(schema.messages)
        .where(eq(schema.messages.organizationId, orgId));
      return Number(r?.c ?? 0);
    },
    delete: async (db, orgId) => {
      const rows = await db
        .delete(schema.messages)
        .where(eq(schema.messages.organizationId, orgId))
        .returning({ id: schema.messages.id });
      return rows.length;
    },
  },
  {
    table: "conversation_summaries",
    count: async (db, orgId) => {
      const convIds = await db
        .select({ id: schema.conversations.id })
        .from(schema.conversations)
        .where(eq(schema.conversations.organizationId, orgId));
      if (convIds.length === 0) return 0;
      const [r] = await db
        .select({ c: count() })
        .from(schema.conversationSummaries)
        .where(
          inArray(
            schema.conversationSummaries.conversationId,
            convIds.map((c) => c.id)
          )
        );
      return Number(r?.c ?? 0);
    },
    delete: async (db, orgId) => {
      const convIds = await db
        .select({ id: schema.conversations.id })
        .from(schema.conversations)
        .where(eq(schema.conversations.organizationId, orgId));
      if (convIds.length === 0) return 0;
      const rows = await db
        .delete(schema.conversationSummaries)
        .where(
          inArray(
            schema.conversationSummaries.conversationId,
            convIds.map((c) => c.id)
          )
        )
        .returning({ id: schema.conversationSummaries.id });
      return rows.length;
    },
  },
  {
    table: "email_messages",
    count: async (db, orgId) => {
      const [r] = await db
        .select({ c: count() })
        .from(schema.emailMessages)
        .where(eq(schema.emailMessages.organizationId, orgId));
      return Number(r?.c ?? 0);
    },
    delete: async (db, orgId) => {
      const rows = await db
        .delete(schema.emailMessages)
        .where(eq(schema.emailMessages.organizationId, orgId))
        .returning({ id: schema.emailMessages.id });
      return rows.length;
    },
  },
  {
    table: "notes",
    count: async (db, orgId) => {
      const [r] = await db
        .select({ c: count() })
        .from(schema.notes)
        .where(eq(schema.notes.organizationId, orgId));
      return Number(r?.c ?? 0);
    },
    delete: async (db, orgId) => {
      const rows = await db
        .delete(schema.notes)
        .where(eq(schema.notes.organizationId, orgId))
        .returning({ id: schema.notes.id });
      return rows.length;
    },
  },
  {
    table: "tasks",
    count: async (db, orgId) => {
      const [r] = await db
        .select({ c: count() })
        .from(schema.tasks)
        .where(eq(schema.tasks.organizationId, orgId));
      return Number(r?.c ?? 0);
    },
    delete: async (db, orgId) => {
      const rows = await db
        .delete(schema.tasks)
        .where(eq(schema.tasks.organizationId, orgId))
        .returning({ id: schema.tasks.id });
      return rows.length;
    },
  },
  {
    table: "activities",
    count: async (db, orgId) => {
      const [r] = await db
        .select({ c: count() })
        .from(schema.activities)
        .where(eq(schema.activities.organizationId, orgId));
      return Number(r?.c ?? 0);
    },
    delete: async (db, orgId) => {
      const rows = await db
        .delete(schema.activities)
        .where(eq(schema.activities.organizationId, orgId))
        .returning({ id: schema.activities.id });
      return rows.length;
    },
  },
  {
    table: "pipeline_history",
    count: async (db, orgId) => {
      const [r] = await db
        .select({ c: count() })
        .from(schema.pipelineHistory)
        .where(eq(schema.pipelineHistory.organizationId, orgId));
      return Number(r?.c ?? 0);
    },
    delete: async (db, orgId) => {
      const rows = await db
        .delete(schema.pipelineHistory)
        .where(eq(schema.pipelineHistory.organizationId, orgId))
        .returning({ id: schema.pipelineHistory.id });
      return rows.length;
    },
  },
  {
    table: "attributions",
    count: async (db, orgId) => {
      const [r] = await db
        .select({ c: count() })
        .from(schema.attributions)
        .where(eq(schema.attributions.organizationId, orgId));
      return Number(r?.c ?? 0);
    },
    delete: async (db, orgId) => {
      const rows = await db
        .delete(schema.attributions)
        .where(eq(schema.attributions.organizationId, orgId))
        .returning({ id: schema.attributions.id });
      return rows.length;
    },
  },

  {
    table: "tracking_events",
    count: async (db, orgId) => {
      const [r] = await db
        .select({ c: count() })
        .from(schema.trackingEvents)
        .where(eq(schema.trackingEvents.organizationId, orgId));
      return Number(r?.c ?? 0);
    },
    delete: async (db, orgId) => {
      const rows = await db
        .delete(schema.trackingEvents)
        .where(eq(schema.trackingEvents.organizationId, orgId))
        .returning({ id: schema.trackingEvents.id });
      return rows.length;
    },
  },
  {
    table: "tracking_sessions",
    count: async (db, orgId) => {
      const [r] = await db
        .select({ c: count() })
        .from(schema.trackingSessions)
        .where(eq(schema.trackingSessions.organizationId, orgId));
      return Number(r?.c ?? 0);
    },
    delete: async (db, orgId) => {
      const rows = await db
        .delete(schema.trackingSessions)
        .where(eq(schema.trackingSessions.organizationId, orgId))
        .returning({ id: schema.trackingSessions.id });
      return rows.length;
    },
  },
  {
    table: "conversations",
    count: async (db, orgId) => {
      const [r] = await db
        .select({ c: count() })
        .from(schema.conversations)
        .where(eq(schema.conversations.organizationId, orgId));
      return Number(r?.c ?? 0);
    },
    delete: async (db, orgId) => {
      const rows = await db
        .delete(schema.conversations)
        .where(eq(schema.conversations.organizationId, orgId))
        .returning({ id: schema.conversations.id });
      return rows.length;
    },
  },
  {
    table: "leads",
    count: async (db, orgId) => {
      const [r] = await db
        .select({ c: count() })
        .from(schema.leads)
        .where(eq(schema.leads.organizationId, orgId));
      return Number(r?.c ?? 0);
    },
    delete: async (db, orgId) => {
      const rows = await db
        .delete(schema.leads)
        .where(eq(schema.leads.organizationId, orgId))
        .returning({ id: schema.leads.id });
      return rows.length;
    },
  },
  {
    table: "contacts",
    count: async (db, orgId) => {
      const [r] = await db
        .select({ c: count() })
        .from(schema.contacts)
        .where(eq(schema.contacts.organizationId, orgId));
      return Number(r?.c ?? 0);
    },
    delete: async (db, orgId) => {
      const rows = await db
        .delete(schema.contacts)
        .where(eq(schema.contacts.organizationId, orgId))
        .returning({ id: schema.contacts.id });
      return rows.length;
    },
  },

];

const KEEP = [
  "organizations",
  "users",
  "settings",
  "campaigns",
  "campaign_daily_metrics",
  "campaign_ad_sets",
  "campaign_ads",
  "ad_sync_states",
  "health_providers",
  "health_plans",
  "email_templates",
  "knowledge_documents",
] as const;

async function main() {
  const url = process.env.DATABASE_URL;
  if (!url) {
    console.error("DATABASE_URL is required (.env / .env.local).");
    process.exit(1);
  }

  const client = postgres(url, { prepare: false, max: 1 });
  const db = drizzle(client, { schema });

  try {
    const [org] = await db
      .select({
        id: schema.organizations.id,
        name: schema.organizations.name,
        slug: schema.organizations.slug,
      })
      .from(schema.organizations)
      .where(eq(schema.organizations.slug, ORG_SLUG))
      .limit(1);

    if (!org || org.slug !== ORG_SLUG) {
      console.error(`Organization slug="${ORG_SLUG}" not found. Aborting.`);
      process.exit(1);
    }

    console.log("=== clear-test-data ===");
    console.log(`mode: ${EXECUTE ? "EXECUTE (writes)" : "DRY-RUN (no writes)"}`);
    console.log(`organization: ${org.name} (slug=${org.slug}, id=${org.id})`);
    console.log("");
    console.log("KEEP (not touched):");
    for (const t of KEEP) console.log(`  - ${t}`);
    console.log("");

    let total = 0;
    console.log("Would clear:");
    for (const step of CLEAR_STEPS) {
      const c = await step.count(db, org.id);
      total += c;
      console.log(`  ${step.table.padEnd(28)} ${c}`);
    }
    console.log(`  ${"TOTAL".padEnd(28)} ${total}`);
    console.log("");

    const [usersRow] = await db
      .select({ c: count() })
      .from(schema.users)
      .where(eq(schema.users.organizationId, org.id));
    const [settingsRow] = await db
      .select({ c: count() })
      .from(schema.settings)
      .where(eq(schema.settings.organizationId, org.id));
    console.log("Preserved (spot-check):");
    console.log(`  users                        ${Number(usersRow?.c ?? 0)}`);
    console.log(`  settings                     ${Number(settingsRow?.c ?? 0)}`);
    console.log("");

    if (!EXECUTE) {
      console.log("DRY-RUN complete. Re-run with --execute to delete inside a transaction.");
      return;
    }

    console.log("Executing transactional delete…");
    await db.transaction(async (tx) => {
      const t = tx as unknown as Db;
      for (const step of CLEAR_STEPS) {
        const deleted = await step.delete(t, org.id);
        console.log(`  deleted ${step.table}: ${deleted}`);
      }

      for (const step of CLEAR_STEPS) {
        const left = await step.count(t, org.id);
        if (left !== 0) {
          throw new Error(
            `Validation failed: ${step.table} still has ${left} row(s) for org ${ORG_SLUG}`
          );
        }
      }

      const [orgStill] = await t
        .select({ id: schema.organizations.id, slug: schema.organizations.slug })
        .from(schema.organizations)
        .where(eq(schema.organizations.slug, ORG_SLUG))
        .limit(1);
      if (!orgStill || orgStill.slug !== ORG_SLUG) {
        throw new Error(`Safety abort: organization ${ORG_SLUG} missing after deletes`);
      }

      const [usersLeft] = await t
        .select({ c: count() })
        .from(schema.users)
        .where(eq(schema.users.organizationId, org.id));
      if (Number(usersLeft?.c ?? 0) < 1) {
        throw new Error(`Safety abort: no users left for ${ORG_SLUG}`);
      }

      const [settingsLeft] = await t
        .select({ c: count() })
        .from(schema.settings)
        .where(eq(schema.settings.organizationId, org.id));
      // settings may be empty in some envs — only ensure we didn't delete org
      void settingsLeft;
    });

    console.log(`COMMIT OK — transactional CRM test data cleared for ${ORG_SLUG}.`);
  } finally {
    await client.end();
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
