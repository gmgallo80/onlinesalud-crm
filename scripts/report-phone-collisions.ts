/**
 * Read-only phone collision report (does NOT mutate data).
 *
 * Usage (with DATABASE_URL pointing at the target DB):
 *   npx tsx scripts/report-phone-collisions.ts
 *
 * Groups contacts by normalizePhone(phone) within each organization and
 * prints clusters where 2+ distinct stored values (or 2+ contact rows)
 * share the same canonical number.
 */
import { eq } from "drizzle-orm";

import { db, isDbConfigured } from "../src/db";
import { contacts, organizations } from "../src/db/schema";
import { normalizePhone } from "../src/lib/phone";

async function main() {
  if (!isDbConfigured()) {
    console.error("DATABASE_URL not configured — aborting (no writes).");
    process.exit(1);
  }

  const orgs = await db.select().from(organizations);
  let collisionGroups = 0;

  for (const org of orgs) {
    const rows = await db
      .select({
        id: contacts.id,
        phone: contacts.phone,
        firstName: contacts.firstName,
        lastName: contacts.lastName,
        whatsappId: contacts.whatsappId,
        createdAt: contacts.createdAt,
      })
      .from(contacts)
      .where(eq(contacts.organizationId, org.id));

    const byCanonical = new Map<string, typeof rows>();
    for (const row of rows) {
      const canonical = normalizePhone(row.phone);
      if (!canonical) continue;
      const list = byCanonical.get(canonical) ?? [];
      list.push(row);
      byCanonical.set(canonical, list);
    }

    for (const [canonical, group] of byCanonical) {
      const distinctStored = new Set(group.map((g) => g.phone));
      if (group.length < 2 && distinctStored.size < 2) continue;
      // Collision: multiple contacts OR one contact whose stored ≠ canonical
      // and another path — report any group with 2+ contacts OR stored≠canonical among multi
      if (group.length < 2) continue;

      collisionGroups += 1;
      console.log("\n=== COLLISION ===");
      console.log(`org=${org.slug} canonical=${canonical}`);
      for (const g of group) {
        console.log(
          `  contact=${g.id} stored=${g.phone} name=${[g.firstName, g.lastName].filter(Boolean).join(" ") || "—"} wa=${g.whatsappId ?? "—"} created=${g.createdAt?.toISOString?.() ?? g.createdAt}`
        );
      }
    }

    // Also flag single contacts whose stored phone ≠ canonical (needs rewrite, not merge)
    const rewrites = rows.filter(
      (r) => r.phone && normalizePhone(r.phone) !== r.phone
    );
    if (rewrites.length) {
      console.log(
        `\n=== NON-CANONICAL STORAGE (${org.slug}): ${rewrites.length} contact(s) ===`
      );
      for (const g of rewrites.slice(0, 50)) {
        console.log(
          `  contact=${g.id} stored=${g.phone} → ${normalizePhone(g.phone)} name=${[g.firstName, g.lastName].filter(Boolean).join(" ") || "—"}`
        );
      }
      if (rewrites.length > 50) {
        console.log(`  … and ${rewrites.length - 50} more`);
      }
    }
  }

  console.log(`\nDone. Collision groups (2+ contacts → same canonical): ${collisionGroups}`);
  console.log("No data was modified.");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
