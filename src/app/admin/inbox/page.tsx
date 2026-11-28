import { and, desc, eq, ilike, inArray, isNull, or, SQL } from "drizzle-orm";

import { db, isDbConfigured } from "@/db";
import {
  contacts,
  conversationSummaries,
  conversations,
  leads,
  healthPlans,
  healthProviders,
  messages,
  tasks,
  users,
} from "@/db/schema";
import {
  InboxView,
  type InboxConversation,
  type InboxMessage,
  type InboxTaskItem,
} from "@/features/inbox/inbox-view";
import {
  canAssignLead,
  canAssignTaskToOthers,
  canViewAllConversations,
  canManageAssistant,
  canManageLeads,
  canViewConversation,
} from "@/lib/auth/policies";
import { requireAuth } from "@/lib/auth/require-auth";
import { resolveDbUserId } from "@/lib/auth/resolve-user";
import { resolveWhatsAppAppSecret } from "@/integrations/whatsapp";
import { listTemplates, templateByName } from "@/integrations/whatsapp/templates";
import { summarizeFamilyGroup } from "@/features/leads/family-group";
import { formatMoneyArs } from "@/lib/money";
import { env } from "@/lib/env";
import { getDefaultOrganizationId } from "@/lib/org";
import { listAssignableUsers } from "@/services/ownership";
import {
  isWithinWhatsAppSession,
  resolveWhatsAppIntegrationStatus,
} from "@/services/whatsapp-inbound";
import { INCOME_TYPE_LABELS, type FamilyMember, type IncomeType, type LeadStage } from "@/types";

function messageExtras(metadata: unknown, templateName: string | null) {
  return {
    templateLabel: templateName ? templateByName(templateName)?.label ?? templateName : null,
    simulated: (metadata as { mode?: unknown } | null)?.mode === "mock",
  };
}

type LeadCoverage = {
  familyGroup: FamilyMember[] | null;
  incomeType: IncomeType | null;
  zone: string | null;
  interestedProvider: string | null;
  quotedProvider: string | null;
  quotedPlan: string | null;
  quotedAmount: string | null;
};

interface InboxPageProps {
  searchParams: Promise<{
    filtro?: string;
    q?: string;
    responsable?: string;
    conversation?: string;
    clasificacion?: string;
  }>;
}

type ConversationRow = {
  id: string;
  mode: InboxConversation["mode"];
  lastMessagePreview: string | null;
  lastMessageAt: Date | null;
  lastCustomerMessageAt: Date | null;
  unreadCount: number;
  needsHuman: boolean;
  contactFirstName: string | null;
  contactLastName: string | null;
  contactPhone: string;
  leadId: string | null;
  leadAssignedToId: string | null;
  leadStage: LeadStage | null;
  commercialClassification: "LEAD" | "NO_LEAD" | null;
  assigneeName: string | null;
  attendedById: string | null;
  attendedByName: string | null;
};

export default async function InboxPage({ searchParams }: InboxPageProps) {
  const session = await requireAuth();
  const params = await searchParams;
  const orgId = await getDefaultOrganizationId();
  const dbUserId = await resolveDbUserId(session);
  const allConversations = canViewAllConversations(session.role);
  const canAssign = canAssignLead(session.role);
  const canChooseTaskAssignee = canAssignTaskToOthers(session.role);
  const deepLinkConversationId = params.conversation?.trim() || null;

  const filterRaw = params.filtro ?? params.responsable ?? "all";
  const filter = filterRaw;
  const classificationRaw = params.clasificacion ?? "all";
  const classificationFilter =
    classificationRaw === "lead" || classificationRaw === "no_lead"
      ? classificationRaw
      : "all";

  const waStatus = resolveWhatsAppIntegrationStatus({
    mode: env.WHATSAPP_MODE,
    phoneNumberId: env.WHATSAPP_PHONE_NUMBER_ID,
    accessToken: env.WHATSAPP_ACCESS_TOKEN,
    appSecret: resolveWhatsAppAppSecret(),
  });
  const whatsappMock =
    waStatus.status === "MOCK" ||
    waStatus.status === "NOT_CONFIGURED" ||
    env.WHATSAPP_MODE !== "live";

  let conversationRows: ConversationRow[] = [];
  let messageRows: InboxMessage[] = [];
  let assignable: Array<{ id: string; fullName: string }> = [];
  const summaries = new Map<string, string>();
  const tasksByLead = new Map<string, InboxTaskItem[]>();
  const coverageByLead = new Map<string, LeadCoverage>();
  let initialConversationId: string | null = null;

  if (isDbConfigured()) {
    try {
      if (canAssign || canChooseTaskAssignee) {
        assignable = await listAssignableUsers(db, orgId);
      }

      const conditions: SQL[] = [eq(conversations.organizationId, orgId)];

      if (!allConversations) {
        if (!dbUserId) {
          conditions.push(
            eq(conversations.id, "00000000-0000-0000-0000-000000000000")
          );
        } else {
          conditions.push(eq(leads.assignedToId, dbUserId));
        }
      } else if (filter === "unassigned") {
        conditions.push(isNull(leads.assignedToId));
      } else if (filter === "mine" && dbUserId) {
        conditions.push(eq(leads.assignedToId, dbUserId));
      } else if (filter === "needs_attention") {
        conditions.push(eq(conversations.needsHuman, true));
      } else if (
        filter &&
        filter !== "all" &&
        filter !== "unassigned" &&
        filter !== "mine" &&
        filter !== "needs_attention"
      ) {
        conditions.push(eq(leads.assignedToId, filter));
      }

      if (classificationFilter === "lead") {
        conditions.push(eq(leads.commercialClassification, "LEAD"));
      } else if (classificationFilter === "no_lead") {
        conditions.push(eq(leads.commercialClassification, "NO_LEAD"));
      }

      if (params.q?.trim()) {
        const q = params.q.trim();
        const digits = q.replace(/\D/g, "");
        conditions.push(
          or(
            ilike(contacts.firstName, `%${q}%`),
            ilike(contacts.lastName, `%${q}%`),
            ilike(contacts.phone, `%${digits || q}%`)
          )!
        );
      }

      const rows = await db
        .select({
          id: conversations.id,
          mode: conversations.mode,
          lastMessagePreview: conversations.lastMessagePreview,
          lastMessageAt: conversations.lastMessageAt,
          lastCustomerMessageAt: conversations.lastCustomerMessageAt,
          unreadCount: conversations.unreadCount,
          needsHuman: conversations.needsHuman,
          contactFirstName: contacts.firstName,
          contactLastName: contacts.lastName,
          contactPhone: contacts.phone,
          leadId: conversations.leadId,
          leadAssignedToId: leads.assignedToId,
          leadStage: leads.stage,
          commercialClassification: leads.commercialClassification,
          assigneeName: users.fullName,
          attendedById: conversations.assignedToId,
        })
        .from(conversations)
        .innerJoin(contacts, eq(conversations.contactId, contacts.id))
        .leftJoin(leads, eq(conversations.leadId, leads.id))
        .leftJoin(users, eq(leads.assignedToId, users.id))
        .where(and(...conditions))
        .orderBy(desc(conversations.lastMessageAt))
        .limit(100);

      let mergedRows = rows;

      // Deep-link: include the target conversation even if the active filter
      // would hide it — but only when the user is authorized to view it.
      if (
        deepLinkConversationId &&
        !mergedRows.some((r) => r.id === deepLinkConversationId)
      ) {
        const [deep] = await db
          .select({
            id: conversations.id,
            mode: conversations.mode,
            lastMessagePreview: conversations.lastMessagePreview,
            lastMessageAt: conversations.lastMessageAt,
            lastCustomerMessageAt: conversations.lastCustomerMessageAt,
            unreadCount: conversations.unreadCount,
            needsHuman: conversations.needsHuman,
            contactFirstName: contacts.firstName,
            contactLastName: contacts.lastName,
            contactPhone: contacts.phone,
            leadId: conversations.leadId,
            leadAssignedToId: leads.assignedToId,
            leadStage: leads.stage,
            commercialClassification: leads.commercialClassification,
              assigneeName: users.fullName,
            attendedById: conversations.assignedToId,
          })
          .from(conversations)
          .innerJoin(contacts, eq(conversations.contactId, contacts.id))
          .leftJoin(leads, eq(conversations.leadId, leads.id))
          .leftJoin(users, eq(leads.assignedToId, users.id))
          .where(
            and(
              eq(conversations.organizationId, orgId),
              eq(conversations.id, deepLinkConversationId)
            )
          )
          .limit(1);

        if (
          deep &&
          canViewConversation(
            session,
            { leadAssignedToId: deep.leadAssignedToId },
            dbUserId
          )
        ) {
          mergedRows = [deep, ...mergedRows];
          initialConversationId = deep.id;
        }
      } else if (
        deepLinkConversationId &&
        mergedRows.some((r) => r.id === deepLinkConversationId)
      ) {
        initialConversationId = deepLinkConversationId;
      }

      const attendedIds = [
        ...new Set(mergedRows.map((r) => r.attendedById).filter(Boolean)),
      ] as string[];
      const attendedMap = new Map<string, string>();
      if (attendedIds.length > 0) {
        const attendedUsers = await db
          .select({ id: users.id, fullName: users.fullName })
          .from(users)
          .where(eq(users.organizationId, orgId));
        for (const u of attendedUsers) {
          if (attendedIds.includes(u.id)) {
            attendedMap.set(u.id, u.fullName);
          }
        }
      }

      conversationRows = mergedRows.map((r) => ({
        ...r,
        leadStage: (r.leadStage as LeadStage | null) ?? null,
        attendedByName: r.attendedById
          ? attendedMap.get(r.attendedById) ?? null
          : null,
      }));

      const leadIds = [
        ...new Set(mergedRows.map((r) => r.leadId).filter(Boolean)),
      ] as string[];
      if (leadIds.length > 0) {
        const coverageRows = await db
          .select({
            id: leads.id,
            familyGroup: leads.familyGroup,
            incomeType: leads.incomeType,
            zone: leads.zone,
            interestedProviderId: leads.interestedProviderId,
            quotedProviderId: leads.quotedProviderId,
            quotedPlan: healthPlans.name,
            quotedAmount: leads.quotedAmount,
          })
          .from(leads)
          .leftJoin(healthPlans, eq(healthPlans.id, leads.quotedPlanId))
          .where(and(eq(leads.organizationId, orgId), inArray(leads.id, leadIds)));
        const providerNames = new Map<string, string>(
          (
            await db
              .select({ id: healthProviders.id, name: healthProviders.name })
              .from(healthProviders)
              .where(eq(healthProviders.organizationId, orgId))
          ).map((p) => [p.id, p.name] as const)
        );
        for (const r of coverageRows) {
          coverageByLead.set(r.id, {
            familyGroup: r.familyGroup,
            incomeType: r.incomeType,
            zone: r.zone,
            interestedProvider: r.interestedProviderId ? providerNames.get(r.interestedProviderId) ?? null : null,
            quotedProvider: r.quotedProviderId ? providerNames.get(r.quotedProviderId) ?? null : null,
            quotedPlan: r.quotedPlan,
            quotedAmount: r.quotedAmount,
          });
        }

        const pendingTasks = await db
          .select({
            id: tasks.id,
            leadId: tasks.leadId,
            title: tasks.title,
            dueAt: tasks.dueAt,
          })
          .from(tasks)
          .where(
            and(
              eq(tasks.organizationId, orgId),
              inArray(tasks.leadId, leadIds),
              or(eq(tasks.status, "PENDING"), eq(tasks.status, "IN_PROGRESS"))!
            )
          )
          .orderBy(tasks.dueAt)
          .limit(200);

        for (const t of pendingTasks) {
          if (!t.leadId) continue;
          const list = tasksByLead.get(t.leadId) ?? [];
          if (list.length < 5) {
            list.push({
              id: t.id,
              title: t.title,
              dueAt: t.dueAt,
            });
            tasksByLead.set(t.leadId, list);
          }
        }
      }

      if (mergedRows.length > 0) {
        const convIds = new Set(mergedRows.map((r) => r.id));
        const allMessages = await db
          .select()
          .from(messages)
          .where(eq(messages.organizationId, orgId))
          .orderBy(messages.createdAt)
          .limit(800);

        messageRows = allMessages
          .filter((m) => convIds.has(m.conversationId))
          .map((m) => ({
            id: m.id,
            conversationId: m.conversationId,
            body: m.body,
            direction: m.direction,
            senderType: m.senderType,
            status: m.status,
            createdAt: m.createdAt,
            ...messageExtras(m.metadata, m.isTemplate ? m.templateName : null),
          }));

        const summaryRows = await db
          .select()
          .from(conversationSummaries)
          .orderBy(desc(conversationSummaries.createdAt))
          .limit(200);
        for (const s of summaryRows) {
          if (convIds.has(s.conversationId) && !summaries.has(s.conversationId)) {
            summaries.set(s.conversationId, s.summary);
          }
        }
      }
    } catch {
      conversationRows = [];
      messageRows = [];
      initialConversationId = null;
    }
  }

  const inboxConversations: InboxConversation[] = conversationRows.map((c) => {
    const cov = c.leadId ? coverageByLead.get(c.leadId) : undefined;
    const quote = cov?.quotedProvider
      ? [cov.quotedProvider, cov.quotedPlan, cov.quotedAmount ? formatMoneyArs(cov.quotedAmount) : null]
          .filter(Boolean)
          .join(" · ")
      : null;
    return {
      id: c.id,
      mode: c.mode,
      lastMessagePreview: c.lastMessagePreview,
      lastMessageAt: c.lastMessageAt,
      unreadCount: c.unreadCount,
      needsHuman: c.needsHuman,
      contactFirstName: c.contactFirstName,
      contactLastName: c.contactLastName,
      contactPhone: c.contactPhone,
      leadId: c.leadId,
      leadStage: c.leadStage,
      commercialClassification: c.commercialClassification ?? "LEAD",
      withinSession: isWithinWhatsAppSession(c.lastCustomerMessageAt),
      summary: summaries.get(c.id) ?? null,
      assigneeLabel: c.assigneeName ?? (c.leadAssignedToId ? null : "Sin asignar"),
      leadAssignedToId: c.leadAssignedToId,
      attendedByLabel: c.attendedByName,
      familySummary: cov?.familyGroup ? summarizeFamilyGroup(cov.familyGroup) || null : null,
      incomeTypeLabel: cov?.incomeType ? INCOME_TYPE_LABELS[cov.incomeType] : null,
      zone: cov?.zone ?? null,
      interestedProvider: cov?.interestedProvider ?? null,
      quoteLabel: quote,
      pendingTasks: c.leadId ? tasksByLead.get(c.leadId) ?? [] : [],
    };
  });

  return (
    <div className="-m-4 min-h-0 md:-m-6">
      <InboxView
        conversations={inboxConversations}
        messages={messageRows}
        assignableUsers={assignable}
        canAssign={canAssign}
        canReplyAll={allConversations}
        canReturnAllToAI={canManageAssistant(session.role)}
        canChangeStage={canManageLeads(session.role)}
        currentUserId={dbUserId}
        currentUserName={session.fullName}
        filter={filter}
        classificationFilter={classificationFilter}
        searchQuery={params.q ?? ""}
        whatsappMock={whatsappMock}
        templates={listTemplates().map((t) => ({ key: t.key, label: t.label, approved: t.approved }))}
        initialConversationId={initialConversationId}
        taskAssignees={
          canChooseTaskAssignee
            ? assignable
            : dbUserId
              ? [{ id: dbUserId, fullName: session.fullName }]
              : []
        }
      />
    </div>
  );
}
