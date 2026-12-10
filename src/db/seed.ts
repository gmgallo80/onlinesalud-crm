/**
 * Seed demo data for Opciones de Salud CRM.
 * All rows marked is_demo=true can be cleared with: npm run db:seed:clear-demo
 *
 * Usage:
 *   npm run db:seed
 *   npm run db:seed:clear-demo
 */
import "dotenv/config";
import { config } from "dotenv";
config({ path: ".env.local" });

import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { eq, and } from "drizzle-orm";
import * as schema from "./schema";
import { computeLeadScore } from "../services/scoring";
import { DEFAULT_HEALTH_PROVIDERS } from "../features/providers/default-catalog";
import { DEFAULT_EMAIL_TEMPLATES } from "../features/email/default-templates";
import { hashPassword } from "../lib/auth/password";
import type { FamilyMember } from "./family";

/** DEMO ONLY — documented in README. Never use in production. */
const DEMO_PASSWORD = "OnlineSaludDemo2026!";
const ORG_SLUG = process.env.NEXT_PUBLIC_ORG_SLUG || "onlinesalud";

const clearOnly = process.argv.includes("--clear-demo");

async function main() {
  const url = process.env.DATABASE_URL;
  if (!url) {
    console.error("DATABASE_URL is required to seed. Set it in .env.local");
    console.error("See .env.example and README.md.");
    process.exit(1);
  }

  const client = postgres(url, { prepare: false, max: 1 });
  const db = drizzle(client, { schema });

  if (clearOnly) {
    console.log("Clearing demo data…");
    // Order matters for FKs — delete children first via cascade from org is easier
    const demoOrgs = await db
      .select()
      .from(schema.organizations)
      .where(eq(schema.organizations.isDemo, true));
    for (const org of demoOrgs) {
      await db.delete(schema.organizations).where(eq(schema.organizations.id, org.id));
    }
    // Also clear demo rows in non-demo org if any
    await db.delete(schema.leads).where(eq(schema.leads.isDemo, true));
    await db.delete(schema.contacts).where(eq(schema.contacts.isDemo, true));
    await db.delete(schema.campaigns).where(eq(schema.campaigns.isDemo, true));
    console.log("Demo data cleared.");
    await client.end();
    return;
  }

  console.log("Seeding…");

  const passwordHash = await hashPassword(DEMO_PASSWORD);

  // Upsert org
  let [org] = await db
    .select()
    .from(schema.organizations)
    .where(eq(schema.organizations.slug, ORG_SLUG))
    .limit(1);

  if (!org) {
    [org] = await db
      .insert(schema.organizations)
      .values({
        name: "Opciones de Salud",
        slug: ORG_SLUG,
        timezone: "America/Argentina/Buenos_Aires",
        isDemo: false,
      })
      .returning();
  }

  // Users
  const userDefs = [
    {
      email: "admin@onlinesalud.demo",
      fullName: "Admin Demo",
      role: "ADMIN" as const,
    },
    {
      email: "manager@onlinesalud.demo",
      fullName: "Gerente Comercial",
      role: "MANAGER" as const,
    },
    {
      email: "agente@onlinesalud.demo",
      fullName: "Vendedora Demo",
      role: "AGENT" as const,
    },
    {
      email: "agente2@onlinesalud.demo",
      fullName: "Vendedor Dos",
      role: "AGENT" as const,
    },
    {
      email: "contactos@onlinesalud.demo",
      fullName: "Manager de Contactos Demo",
      role: "CONTACT_MANAGER" as const,
    },
  ];

  const users: (typeof schema.users.$inferSelect)[] = [];
  for (const u of userDefs) {
    const existing = await db
      .select()
      .from(schema.users)
      .where(
        and(eq(schema.users.organizationId, org.id), eq(schema.users.email, u.email))
      )
      .limit(1);
    if (existing[0]) {
      // Ensure demo password is set for existing users
      if (!existing[0].passwordHash) {
        const [updated] = await db
          .update(schema.users)
          .set({ passwordHash, updatedAt: new Date() })
          .where(eq(schema.users.id, existing[0].id))
          .returning();
        users.push(updated);
      } else {
        users.push(existing[0]);
      }
    } else {
      const [created] = await db
        .insert(schema.users)
        .values({
          organizationId: org.id,
          email: u.email,
          fullName: u.fullName,
          role: u.role,
          passwordHash,
          isDemo: true,
        })
        .returning();
      users.push(created);
    }
  }

  // Settings
  await db
    .insert(schema.settings)
    .values([
      {
        organizationId: org.id,
        key: "business_hours",
        value: {
          timezone: "America/Argentina/Buenos_Aires",
          days: {
            mon: { start: "09:00", end: "18:00" },
            tue: { start: "09:00", end: "18:00" },
            wed: { start: "09:00", end: "18:00" },
            thu: { start: "09:00", end: "18:00" },
            fri: { start: "09:00", end: "18:00" },
            sat: null,
            sun: null,
          },
        },
      },
      {
        organizationId: org.id,
        key: "ai",
        value: {
          outsideHoursMode: "AI_AUTO",
          insideHoursMode: "AI_ASSIST",
          // Automatic attention stays OFF until an admin turns it on (AI_MODE).
          enabled: false,
        },
      },
      {
        organizationId: org.id,
        key: "whatsapp",
        value: {
          mode: process.env.WHATSAPP_MODE ?? "mock",
          phoneNumberId: process.env.WHATSAPP_PHONE_NUMBER_ID || undefined,
          businessAccountId:
            process.env.WHATSAPP_BUSINESS_ACCOUNT_ID || undefined,
          templates: [],
        },
      },
      {
        organizationId: org.id,
        key: "whatsapp_templates",
        value: { items: [] },
      },
    ])
    .onConflictDoNothing();

  // Catalog of providers and plans (only when the org has none)
  const existingProviders = await db
    .select()
    .from(schema.healthProviders)
    .where(eq(schema.healthProviders.organizationId, org.id));
  if (existingProviders.length === 0) {
    for (const [i, p] of DEFAULT_HEALTH_PROVIDERS.entries()) {
      const [provider] = await db
        .insert(schema.healthProviders)
        .values({ organizationId: org.id, name: p.name, slug: p.slug, sortOrder: i })
        .returning();
      await db.insert(schema.healthPlans).values(
        p.plans.map((name, j) => ({ organizationId: org.id, providerId: provider.id, name, sortOrder: j }))
      );
    }
  }
  const providers = await db
    .select()
    .from(schema.healthProviders)
    .where(eq(schema.healthProviders.organizationId, org.id));
  const plans = await db.select().from(schema.healthPlans).where(eq(schema.healthPlans.organizationId, org.id));

  // Email templates
  await db
    .insert(schema.emailTemplates)
    .values(DEFAULT_EMAIL_TEMPLATES.map((t) => ({ organizationId: org.id, key: t.key, name: t.name, subject: t.subject, body: t.body })))
    .onConflictDoNothing();

  // Campaigns
  const campaignRows = await db
    .insert(schema.campaigns)
    .values([
      {
        organizationId: org.id,
        name: "Meta — Cotizá tu prepaga",
        platform: "META",
        spend: "142000",
        currency: "ARS",
        budget: "250000",
        status: "ACTIVE",
        utmCampaign: "cotiza-prepaga-meta",
        startDate: "2026-11-01",
        isDemo: true,
      },
      {
        organizationId: org.id,
        name: "Google — Prepagas CABA",
        platform: "GOOGLE",
        spend: "98000",
        currency: "ARS",
        budget: "200000",
        status: "ACTIVE",
        utmCampaign: "prepagas-caba",
        startDate: "2026-11-01",
        isDemo: true,
      },
      {
        organizationId: org.id,
        name: "Orgánico / Directo",
        platform: "ORGANIC",
        spend: "0",
        currency: "ARS",
        status: "ACTIVE",
        utmCampaign: "organic",
        isDemo: true,
      },
    ])
    .returning();

  const zones = ["Palermo", "Caballito", "Belgrano", "Quilmes", "San Isidro", "La Plata", "Flores", "Morón"];
  const incomeTypes = ["RELACION_DEPENDENCIA", "MONOTRIBUTO", "PARTICULAR", "AUTONOMO", "SERVICIO_DOMESTICO"] as const;
  const path = ["NEW", "CONTACTED", "QUOTED", "DOCUMENTATION", "SUBMITTED", "WON"] as const;
  const finalStages = ["NEW", "CONTACTED", "QUOTED", "QUOTED", "DOCUMENTATION", "SUBMITTED", "WON", "WON", "LOST", "CONTACTED"] as const;
  const timelines = ["ASAP", "1_3_MONTHS", "3_6_MONTHS", "EVALUATING"] as const;
  const lostReasons = ["PRICE", "NO_RESPONSE", "STAYED_CURRENT"] as const;
  const DAY = 86_400_000;

  const existingDemoLeads = await db
    .select()
    .from(schema.leads)
    .where(and(eq(schema.leads.organizationId, org.id), eq(schema.leads.isDemo, true)));

  if (existingDemoLeads.length < 20) {
    for (let i = 0; i < 20; i++) {
      const phone = `549111234${String(1000 + i).slice(-4)}`;
      const [contact] = await db
        .insert(schema.contacts)
        .values({
          organizationId: org.id,
          firstName: `Cliente${i + 1}`,
          lastName: "Demo",
          phone,
          email: i % 3 === 0 ? `cliente${i + 1}@demo.onlinesalud` : null,
          isDemo: true,
        })
        .onConflictDoNothing()
        .returning();

      const contactId =
        contact?.id ??
        (
          await db
            .select()
            .from(schema.contacts)
            .where(and(eq(schema.contacts.organizationId, org.id), eq(schema.contacts.phone, phone)))
            .limit(1)
        )[0].id;

      const zone = zones[i % zones.length];
      const timeline = timelines[i % timelines.length];
      const incomeType = incomeTypes[i % incomeTypes.length];
      const familyGroup: FamilyMember[] = [{ relation: "TITULAR", age: 28 + (i % 30) }];
      if (i % 2 === 0) familyGroup.push({ relation: "CONYUGE", age: 27 + (i % 28) });
      if (i % 3 === 0) familyGroup.push({ relation: "HIJO", age: i % 12 });
      const provider = providers[i % providers.length];
      const providerPlans = plans.filter((pl) => pl.providerId === provider.id);
      const plan = providerPlans[i % Math.max(providerPlans.length, 1)];
      const stage = finalStages[i % finalStages.length];
      const reachedIndex = stage === "LOST" ? 2 : path.indexOf(stage as (typeof path)[number]);
      const quoted = reachedIndex >= 2;
      const createdAt = new Date(Date.now() - (25 - i) * DAY);
      const scoring = computeLeadScore({
        timeline,
        familyMembersWithAge: familyGroup.length,
        incomeType,
        zone,
        hasInterestedProvider: i % 2 === 0,
        hasEmail: i % 3 === 0,
        whatsappResponded: i % 4 !== 0,
      });

      const campaign = campaignRows[i % campaignRows.length];
      const agent = users[2 + (i % 2)];

      const [lead] = await db
        .insert(schema.leads)
        .values({
          organizationId: org.id,
          contactId,
          campaignId: campaign.id,
          assignedToId: agent.id,
          stage,
          score: scoring.score,
          scoreBand: scoring.band,
          scoreBreakdown: scoring.breakdown,
          timeline,
          familyGroup,
          incomeType,
          grossSalary: incomeType === "RELACION_DEPENDENCIA" ? String(900000 + i * 50000) : null,
          currentCoverage: i % 2 === 0 ? "OSDE (obra social sindical)" : null,
          zone,
          interestedProviderId: i % 2 === 0 ? provider.id : null,
          quotedProviderId: quoted ? provider.id : null,
          quotedPlanId: quoted && plan ? plan.id : null,
          quotedAmount: quoted ? String(85000 + familyGroup.length * 55000 + i * 1000) : null,
          quotedAt: quoted ? new Date(createdAt.getTime() + 3 * DAY) : null,
          enrollmentDate: stage === "WON" ? new Date(createdAt.getTime() + 15 * DAY).toISOString().slice(0, 10) : null,
          source: campaign.platform === "ORGANIC" ? "whatsapp" : campaign.platform.toLowerCase() + "_ads",
          consentAt: new Date(),
          consentVersion: "v1",
          lastContactAt: new Date(Date.now() - i * DAY),
          lostReason: stage === "LOST" ? lostReasons[i % lostReasons.length] : null,
          createdAt,
          isDemo: true,
        })
        .returning();

      await db.insert(schema.attributions).values({
        organizationId: org.id,
        leadId: lead.id,
        firstSource: campaign.platform === "GOOGLE" ? "google" : campaign.platform === "META" ? "meta" : "direct",
        firstMedium: campaign.platform === "ORGANIC" ? "organic" : "cpc",
        firstCampaign: campaign.utmCampaign,
        firstTouchAt: createdAt,
        lastSource: campaign.platform === "GOOGLE" ? "google" : campaign.platform === "META" ? "meta" : "direct",
        lastMedium: campaign.platform === "ORGANIC" ? "organic" : "cpc",
        lastCampaign: campaign.utmCampaign,
        lastTouchAt: createdAt,
        convertedAt: createdAt,
      });

      // Realistic history: one transition per stage reached, a few days apart.
      const history: { fromStage: (typeof path)[number] | "LOST" | null; toStage: (typeof path)[number] | "LOST"; at: Date }[] = [
        { fromStage: null, toStage: "NEW", at: createdAt },
      ];
      for (let s = 1; s <= reachedIndex; s++) {
        history.push({ fromStage: path[s - 1], toStage: path[s], at: new Date(createdAt.getTime() + s * (1 + (i % 3)) * DAY) });
      }
      if (stage === "LOST") {
        history.push({ fromStage: "QUOTED", toStage: "LOST", at: new Date(createdAt.getTime() + 9 * DAY) });
      }
      for (const h of history) {
        await db.insert(schema.pipelineHistory).values({
          organizationId: org.id,
          leadId: lead.id,
          fromStage: h.fromStage,
          toStage: h.toStage,
          changedById: agent.id,
          createdAt: h.at,
        });
      }

      await db.insert(schema.activities).values({
        organizationId: org.id,
        leadId: lead.id,
        contactId,
        type: "lead_created",
        description: "Oportunidad demo creada por seed",
        metadata: { demo: true },
      });

      await db.insert(schema.tasks).values({
        organizationId: org.id,
        leadId: lead.id,
        assignedToId: agent.id,
        type: quoted ? "FOLLOW_UP" : "QUOTE",
        status: i % 4 === 0 ? "COMPLETED" : "PENDING",
        priority: i % 3 === 0 ? "HIGH" : "MEDIUM",
        title: quoted ? `Seguimiento de cotización · ${provider.name}` : `Preparar cotización · ${zone}`,
        dueAt: new Date(Date.now() + (i - 5) * DAY),
        isDemo: true,
      });

      if (i % 3 === 0) {
        const [conv] = await db
          .insert(schema.conversations)
          .values({
            organizationId: org.id,
            contactId,
            leadId: lead.id,
            assignedToId: agent.id,
            mode: i % 6 === 0 ? "AI_ACTIVE" : "HUMAN_ACTIVE",
            lastMessageAt: new Date(),
            lastMessagePreview: "Hola, quiero cotizar una prepaga",
            unreadCount: i % 6 === 0 ? 1 : 0,
            isDemo: true,
          })
          .returning();

        await db.insert(schema.messages).values([
          {
            organizationId: org.id,
            conversationId: conv.id,
            direction: "INBOUND",
            senderType: "CONTACT",
            body: `Hola, quiero cotizar una prepaga para mi familia. Vivimos en ${zone}.`,
            status: "READ",
          },
          {
            organizationId: org.id,
            conversationId: conv.id,
            direction: "OUTBOUND",
            senderType: i % 6 === 0 ? "AI" : "AGENT",
            senderUserId: i % 6 === 0 ? null : agent.id,
            body: "¡Hola! Gracias por escribirnos. ¿Para quiénes sería el plan y qué edades tienen?",
            status: "DELIVERED",
          },
        ]);
      }
    }
  }

  console.log("Seed complete.");
  console.log(`Organization: ${org.name} (${org.id})`);
  console.log(`Demo users (password DEMO): ${DEMO_PASSWORD}`);
  console.log("  admin@onlinesalud.demo / manager@onlinesalud.demo / agente@onlinesalud.demo / agente2@onlinesalud.demo");
  console.log("Or use DEMO_AUTH_ENABLED role picker at /login (dev only).");
  await client.end();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
