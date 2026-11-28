import Link from "next/link";
import { and, desc, eq } from "drizzle-orm";

import { PageHeader } from "@/components/admin/page-header";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { db, isDbConfigured } from "@/db";
import { contacts, conversations, leads } from "@/db/schema";
import { PendingSuggestionActions } from "@/features/assistant/pending-suggestion-actions";
import { assistantSuggestions } from "@/db/schema";
import {
  canAccessAiPending,
  canManageAssistant,
  canViewAllConversations,
} from "@/lib/auth/policies";
import { requireCapability } from "@/lib/auth/require-auth";
import { resolveDbUserId } from "@/lib/auth/resolve-user";
import { getDefaultOrganizationId } from "@/lib/org";

export default async function AssistantPendingPage() {
  const session = await requireCapability(canAccessAiPending);
  const orgId = await getDefaultOrganizationId();
  const dbUserId = await resolveDbUserId(session);

  if (!isDbConfigured()) {
    return (
      <div className="p-6 text-sm text-muted-foreground">DB no configurada.</div>
    );
  }

  const pendingHuman = await db
    .select({
      id: conversations.id,
      preview: conversations.lastMessagePreview,
      reason: conversations.needsHumanReason,
      priority: conversations.needsHumanPriority,
      leadId: conversations.leadId,
      contactName: contacts.firstName,
      assignedToId: leads.assignedToId,
    })
    .from(conversations)
    .leftJoin(contacts, eq(contacts.id, conversations.contactId))
    .leftJoin(leads, eq(leads.id, conversations.leadId))
    .where(
      and(
        eq(conversations.organizationId, orgId),
        eq(conversations.needsHuman, true)
      )
    )
    .orderBy(desc(conversations.updatedAt))
    .limit(50);

  const filteredHuman = canViewAllConversations(session.role)
    ? pendingHuman
    : pendingHuman.filter((r) => r.assignedToId === dbUserId);

  const suggestions = await db
    .select()
    .from(assistantSuggestions)
    .where(
      and(
        eq(assistantSuggestions.organizationId, orgId),
        eq(assistantSuggestions.status, "PENDING")
      )
    )
    .orderBy(desc(assistantSuggestions.createdAt))
    .limit(30);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Pendientes de IA"
        description="Conversaciones que requieren revisión humana y sugerencias pendientes."
        actions={
          canManageAssistant(session.role) ? (
            <Link
              href="/admin/settings/assistant"
              className="text-sm text-brand underline-offset-2 hover:underline"
            >
              Configuración Asistente
            </Link>
          ) : null
        }
      />

      <section className="space-y-2">
        <h2 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">
          Requiere revisión humana
        </h2>
        <div className="space-y-2">
          {filteredHuman.map((c) => (
            <Card key={c.id}>
              <CardContent className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm">
                <div className="min-w-0">
                  <p className="font-medium">
                    {c.contactName ?? "Contacto"}{" "}
                    <Badge variant="outline" className="ml-1 text-[10px]">
                      {c.priority ?? "MEDIUM"}
                    </Badge>
                  </p>
                  <p className="truncate text-xs text-muted-foreground">
                    {c.reason ?? "Sin motivo"} — {c.preview}
                  </p>
                </div>
                <Link
                  href={`/admin/inbox?c=${c.id}`}
                  className="text-xs text-brand underline-offset-2 hover:underline"
                >
                  Abrir en Inbox
                </Link>
              </CardContent>
            </Card>
          ))}
          {filteredHuman.length === 0 && (
            <p className="text-sm text-muted-foreground">No hay pendientes.</p>
          )}
        </div>
      </section>

      <section className="space-y-2">
        <h2 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">
          Sugerencias pendientes
        </h2>
        <div className="space-y-2">
          {suggestions.map((s) => (
            <Card key={s.id}>
              <CardContent className="space-y-2 py-3 text-sm">
                <p className="whitespace-pre-wrap">{s.suggestedBody}</p>
                <PendingSuggestionActions suggestionId={s.id} />
              </CardContent>
            </Card>
          ))}
          {suggestions.length === 0 && (
            <p className="text-sm text-muted-foreground">Sin sugerencias.</p>
          )}
        </div>
      </section>
    </div>
  );
}
