/**
 * Local E2E WhatsApp ownership flow (no browser).
 * Run: npx tsx scripts/e2e-whatsapp-flow.ts
 */
import { and, eq } from "drizzle-orm";
import { nanoid } from "nanoid";

import { db, isDbConfigured } from "../src/db";
import {
  contacts,
  conversations,
  leads,
  messages,
  organizations,
  users,
} from "../src/db/schema";
import { canViewConversation } from "../src/lib/auth/policies";
import { env } from "../src/lib/env";
import { assignLead } from "../src/services/ownership";
import {
  processWhatsAppInbound,
  isWithinWhatsAppSession,
} from "../src/services/whatsapp-inbound";
import { takeConversationHuman } from "../src/services/ai-assistant";

async function main() {
  if (!isDbConfigured()) {
    console.error("DATABASE_URL required");
    process.exit(1);
  }

  const phone = `54911${String(Date.now()).slice(-8)}`;
  const waId = `wamid.e2e_${nanoid(10)}`;

  const [org] = await db
    .select()
    .from(organizations)
    .where(eq(organizations.slug, env.NEXT_PUBLIC_ORG_SLUG))
    .limit(1);
  if (!org) throw new Error("no org — run db:seed");

  const agents = await db
    .select()
    .from(users)
    .where(and(eq(users.organizationId, org.id), eq(users.role, "AGENT"), eq(users.isActive, true)));
  if (agents.length < 2) throw new Error("need 2 active AGENTs in seed");

  const agentA = agents[0];
  const agentB = agents[1];
  const [admin] = await db
    .select()
    .from(users)
    .where(and(eq(users.organizationId, org.id), eq(users.role, "ADMIN")))
    .limit(1);

  console.log("1. Simulate inbound…");
  const r1 = await processWhatsAppInbound(db, org.id, [
    {
      waMessageId: waId,
      from: phone,
      timestamp: String(Math.floor(Date.now() / 1000)),
      type: "text",
      text: "Hola E2E quiero tasar",
    },
  ]);
  console.log("   ", r1);

  const contact = await db.query.contacts.findFirst({
    where: and(eq(contacts.organizationId, org.id), eq(contacts.phone, phone)),
  });
  const lead = await db.query.leads.findFirst({
    where: and(eq(leads.organizationId, org.id), eq(leads.contactId, contact!.id)),
  });
  const conv = await db.query.conversations.findFirst({
    where: and(eq(conversations.organizationId, org.id), eq(conversations.contactId, contact!.id)),
  });
  const msg = await db.query.messages.findFirst({
    where: eq(messages.waMessageId, waId),
  });

  console.log("2. Contact", contact!.id);
  console.log("3. Lead", lead!.id, "assigned", lead!.assignedToId, "source", lead!.source);
  console.log("4. UNASSIGNED?", lead!.assignedToId === null);
  console.log("5. Conversation", conv!.id);
  console.log("6. Message", msg!.id);
  if (lead!.assignedToId !== null) throw new Error("expected UNASSIGNED");

  console.log("7. Duplicate webhook…");
  const r2 = await processWhatsAppInbound(db, org.id, [
    {
      waMessageId: waId,
      from: phone,
      timestamp: String(Math.floor(Date.now() / 1000)),
      type: "text",
      text: "Hola E2E quiero tasar",
    },
  ]);
  if (r2.duplicates !== 1) throw new Error("expected duplicate");
  console.log("   OK duplicates=", r2.duplicates);

  console.log("8. Assign to AGENT A", agentA.email);
  await assignLead({
    db,
    orgId: org.id,
    leadId: lead!.id,
    newAssigneeUserId: agentA.id,
    actorUserId: admin?.id ?? null,
    actorRole: "ADMIN",
    actorName: "E2E Admin",
  });

  const sessionA = { role: "AGENT" as const, id: agentA.id };
  const sessionB = { role: "AGENT" as const, id: agentB.id };
  const sessionMgr = { role: "MANAGER" as const, id: "mgr" };

  console.log(
    "9. A sees?",
    canViewConversation(sessionA, { leadAssignedToId: agentA.id }, agentA.id)
  );
  console.log(
    "10. B denied?",
    !canViewConversation(sessionB, { leadAssignedToId: agentA.id }, agentB.id)
  );
  console.log(
    "11. MANAGER sees?",
    canViewConversation(sessionMgr, { leadAssignedToId: agentA.id }, "mgr")
  );

  console.log("12. Take conversation → HUMAN_ACTIVE");
  await takeConversationHuman(db, conv!.id, agentA.id);
  const afterTake = await db.query.conversations.findFirst({
    where: eq(conversations.id, conv!.id),
  });
  if (afterTake!.mode !== "HUMAN_ACTIVE") throw new Error("expected HUMAN_ACTIVE");
  console.log("   mode", afterTake!.mode, "session", isWithinWhatsAppSession(afterTake!.lastCustomerMessageAt));

  console.log("13. Reassign A → B");
  await assignLead({
    db,
    orgId: org.id,
    leadId: lead!.id,
    newAssigneeUserId: agentB.id,
    actorUserId: admin?.id ?? null,
    actorRole: "ADMIN",
    actorName: "E2E Admin",
  });
  const lead2 = await db.query.leads.findFirst({ where: eq(leads.id, lead!.id) });
  console.log(
    "14. A loses?",
    !canViewConversation(sessionA, { leadAssignedToId: lead2!.assignedToId }, agentA.id)
  );
  console.log(
    "15. B gains?",
    canViewConversation(sessionB, { leadAssignedToId: lead2!.assignedToId }, agentB.id)
  );

  // cleanup
  await db.delete(messages).where(eq(messages.conversationId, conv!.id));
  await db.delete(conversations).where(eq(conversations.id, conv!.id));
  await db.delete(leads).where(eq(leads.id, lead!.id));
  await db.delete(contacts).where(eq(contacts.id, contact!.id));

  console.log("\nE2E WhatsApp flow PASS");
  process.exit(0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
