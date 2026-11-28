"use client";

import { useEffect, useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter, usePathname } from "next/navigation";
import { toast } from "sonner";
import {
  ArrowLeft,
  ChevronRight,
  Info,
  MessageSquare,
  Plus,
} from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Textarea } from "@/components/ui/textarea";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { AssignLeadSelect } from "@/features/leads/assign-lead-select";
import {
  changeStage,
  classifyLeadCommercial,
  markConversationRead,
  returnToAI,
  retryInboxMessage,
  sendInboxTemplateMessage,
  sendInboxMessage,
  takeConversation,
} from "@/features/leads/actions";
import {
  CreateTaskDialog,
  type TaskAssigneeOption,
  type TaskLeadOption,
} from "@/features/tasks/create-task-dialog";
import { useComposerDrafts } from "./composer-drafts";
import type { WhatsAppTemplateKey } from "@/integrations/whatsapp/templates";
import {
  formatDayMonth,
  formatTime,
  formatWeekdayDateTime,
  isSameZonedDay,
} from "@/lib/datetime";
import { cn, displayName, displayPhone, normalizePhone } from "@/lib/utils";
import {
  ACTIVE_PIPELINE_STAGES,
  COMMERCIAL_CLASSIFICATION_LABELS,
  CONVERSATION_MODE_LABELS,
  LEAD_STAGE_LABELS,
  NO_LEAD_REASON_LABELS,
  NO_LEAD_REASONS,
  type CommercialClassification,
  type LeadStage,
  type NoLeadReason,
} from "@/types";

export interface InboxConversation {
  id: string;
  mode: "AI_ACTIVE" | "HUMAN_ACTIVE" | "PAUSED";
  lastMessagePreview: string | null;
  lastMessageAt: Date | null;
  unreadCount: number;
  needsHuman: boolean;
  contactFirstName: string | null;
  contactLastName: string | null;
  contactPhone: string;
  leadId: string | null;
  leadStage: LeadStage | null;
  commercialClassification: CommercialClassification;
  withinSession: boolean;
  summary: string | null;
  assigneeLabel: string | null;
  leadAssignedToId: string | null;
  attendedByLabel: string | null;
  /** "Titular 42 · Cónyuge 40 · 2 hijos (8, 5)" */
  familySummary: string | null;
  incomeTypeLabel: string | null;
  zone: string | null;
  interestedProvider: string | null;
  quoteLabel: string | null;
  pendingTasks: InboxTaskItem[];
}

export interface InboxTaskItem {
  id: string;
  title: string;
  dueAt: Date | null;
}

export interface InboxMessage {
  id: string;
  conversationId: string;
  body: string | null;
  direction: "INBOUND" | "OUTBOUND";
  senderType: "CONTACT" | "AGENT" | "AI" | "SYSTEM";
  status: "PENDING" | "SENT" | "DELIVERED" | "READ" | "FAILED";
  createdAt: Date;
  /** Template label when the message was an approved template. */
  templateLabel?: string | null;
  /** Stored by the mock client: it never left through WhatsApp. */
  simulated?: boolean;
}

export interface InboxAssignableUser {
  id: string;
  fullName: string;
}

type FilterKey = "all" | "unassigned" | "mine" | "needs_attention" | string;

interface InboxViewProps {
  conversations: InboxConversation[];
  messages: InboxMessage[];
  assignableUsers?: InboxAssignableUser[];
  canAssign?: boolean;
  /** Reply on any conversation, not only on leads owned by the viewer. */
  canReplyAll?: boolean;
  /** Hand any conversation back to the AI, not only the viewer's own leads. */
  canReturnAllToAI?: boolean;
  canChangeStage?: boolean;
  currentUserId?: string | null;
  currentUserName?: string | null;
  filter?: FilterKey;
  classificationFilter?: "all" | "lead" | "no_lead";
  searchQuery?: string;
  whatsappMock?: boolean;
  /** Approved WhatsApp templates (outside the 24h window only these can be sent). */
  templates?: { key: WhatsAppTemplateKey; label: string; approved: boolean }[];
  /** Deep-link from /admin/inbox?conversation=… or lead WhatsApp bridge */
  initialConversationId?: string | null;
  taskAssignees?: TaskAssigneeOption[];
}

function formatListTime(value: Date | null): string {
  if (!value) return "";
  return isSameZonedDay(value, new Date())
    ? formatTime(value)
    : formatDayMonth(value);
}

function formatMessageTime(value: Date): string {
  return formatTime(value);
}

function formatTaskDue(dueAt: Date | null): string {
  return formatWeekdayDateTime(dueAt);
}

const MOCK_NOTICE = "Modo prueba: no se envió por WhatsApp";
const MOCK_DETAIL = "El mensaje quedó solo en el chat del CRM.";

function statusHint(status: InboxMessage["status"]): string | null {
  if (status === "FAILED") return "Falló";
  if (status === "PENDING") return "Enviando…";
  if (status === "READ") return "Leído";
  if (status === "DELIVERED") return "Entregado";
  if (status === "SENT") return "Enviado";
  return null;
}

function emptyCopy(filter: FilterKey): string {
  if (filter === "unassigned") return "No hay conversaciones sin asignar.";
  if (filter === "needs_attention") return "No hay conversaciones que necesiten atención.";
  if (filter === "mine") return "No tenés conversaciones asignadas.";
  return "No hay conversaciones todavía.";
}

type MobilePane = "list" | "chat" | "info";

export function InboxView({
  conversations,
  messages,
  assignableUsers = [],
  canAssign = false,
  canReplyAll = false,
  canReturnAllToAI = false,
  canChangeStage = false,
  currentUserId = null,
  currentUserName = null,
  filter = "all",
  classificationFilter = "all",
  searchQuery = "",
  whatsappMock = false,
  templates = [],
  initialConversationId = null,
  taskAssignees = [],
}: InboxViewProps) {
  const router = useRouter();
  const pathname = usePathname();
  const composer = useComposerDrafts(currentUserId);
  const approvedTemplates = templates.filter((t) => t.approved);
  const [templateKey, setTemplateKey] = useState<WhatsAppTemplateKey | "">("");
  const [localSearch, setLocalSearch] = useState(searchQuery);
  const [pending, startTransition] = useTransition();
  const [taskOpen, setTaskOpen] = useState(false);
  const [noLeadReason, setNoLeadReason] = useState<NoLeadReason>("SPAM");
  const [noLeadComment, setNoLeadComment] = useState("");
  const [mobilePane, setMobilePane] = useState<MobilePane>(
    initialConversationId ? "chat" : "list"
  );
  const [infoOpen, setInfoOpen] = useState(false);
  /** Local override while URL catches up after a click; URL is source of truth on load/refresh */
  const [pickedId, setPickedId] = useState<string | null>(null);

  const selectedId =
    (pickedId && conversations.some((c) => c.id === pickedId) && pickedId) ||
    (initialConversationId &&
      conversations.some((c) => c.id === initialConversationId) &&
      initialConversationId) ||
    conversations[0]?.id ||
    null;

  const filtered = useMemo(() => {
    const q = localSearch.trim().toLowerCase();
    if (!q) return conversations;
    const digits = q.replace(/\D/g, "");
    const qCanonical = digits ? normalizePhone(digits) : "";
    return conversations.filter((c) => {
      const name = displayName(c.contactFirstName, c.contactLastName).toLowerCase();
      const phoneCanonical = normalizePhone(c.contactPhone);
      return (
        name.includes(q) ||
        c.contactPhone.includes(q) ||
        (digits.length > 0 && c.contactPhone.includes(digits)) ||
        (qCanonical.length > 0 && phoneCanonical.includes(qCanonical)) ||
        (c.zone?.toLowerCase().includes(q) ?? false)
      );
    });
  }, [conversations, localSearch]);

  const selected =
    filtered.find((c) => c.id === selectedId) ??
    conversations.find((c) => c.id === selectedId) ??
    null;
  const activeId = selected?.id ?? null;
  const threadMessages = messages.filter((m) => m.conversationId === activeId);
  const activeDraft = activeId ? composer.drafts[activeId] : undefined;
  const draft = activeDraft?.text ?? "";

  function setDraft(text: string) {
    if (!activeId) return;
    composer.update(activeId, { text });
  }

  useEffect(() => {
    if (!activeId) return;
    const conv = conversations.find((c) => c.id === activeId);
    if (conv && conv.unreadCount > 0) {
      void markConversationRead(activeId);
    }
  }, [activeId, conversations]);

  function pushFilter(next: FilterKey) {
    const params = new URLSearchParams();
    if (next && next !== "all") params.set("filtro", next);
    if (classificationFilter && classificationFilter !== "all") {
      params.set("clasificacion", classificationFilter);
    }
    if (localSearch.trim()) params.set("q", localSearch.trim());
    const qs = params.toString();
    router.push(qs ? `${pathname}?${qs}` : pathname);
  }

  function pushClassification(next: "all" | "lead" | "no_lead") {
    const params = new URLSearchParams();
    if (filter && filter !== "all") params.set("filtro", filter);
    if (next !== "all") params.set("clasificacion", next);
    if (localSearch.trim()) params.set("q", localSearch.trim());
    if (selectedId) params.set("conversation", selectedId);
    const qs = params.toString();
    router.push(qs ? `${pathname}?${qs}` : pathname);
  }

  function syncConversationUrl(id: string) {
    const params = new URLSearchParams();
    if (filter && filter !== "all") params.set("filtro", filter);
    if (classificationFilter && classificationFilter !== "all") {
      params.set("clasificacion", classificationFilter);
    }
    if (localSearch.trim()) params.set("q", localSearch.trim());
    params.set("conversation", id);
    router.replace(`${pathname}?${params.toString()}`);
  }

  function selectConversation(id: string) {
    setPickedId(id);
    setMobilePane("chat");
    syncConversationUrl(id);
  }

  function handleSend() {
    if (!activeId) return;
    if (!draft.trim()) return;
    startTransition(async () => {
      const result = await sendInboxMessage({
        conversationId: activeId,
        body: draft,
      });
      if (result.ok) {
        toast.success(whatsappMock ? "Mensaje registrado (modo prueba)" : "Mensaje enviado");
        setDraft("");
      } else {
        toast.error(result.error);
      }
    });
  }

  function handleSendTemplate() {
    if (!activeId || !templateKey) return;
    const key = templateKey;
    startTransition(async () => {
      const result = await sendInboxTemplateMessage(activeId, key);
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      toast.success(
        result.mode === "template_sent" && result.alreadySent
          ? "Plantilla ya enviada recientemente"
          : "Plantilla enviada"
      );
      setTemplateKey("");
      router.refresh();
    });
  }

  function handleTake() {
    if (!activeId) return;
    startTransition(async () => {
      const result = await takeConversation(activeId);
      if (result.ok) {
        toast.success("Conversación tomada");
        router.refresh();
      } else toast.error(result.error);
    });
  }

  function handleReturnAI() {
    if (!activeId) return;
    startTransition(async () => {
      const result = await returnToAI(activeId);
      if (result.ok) {
        toast.success("IA activada");
        router.refresh();
      } else toast.error(result.error);
    });
  }

  function handleRetry(messageId: string) {
    startTransition(async () => {
      const result = await retryInboxMessage(messageId);
      if (!result.ok) toast.error(result.error);
      else if (result.simulated) toast.message(MOCK_NOTICE, { description: MOCK_DETAIL });
      else toast.success("Reenviado");
    });
  }

  function handleMarkNoLead() {
    if (!selected?.leadId) return;
    startTransition(async () => {
      const result = await classifyLeadCommercial({
        leadId: selected.leadId!,
        classification: "NO_LEAD",
        reason: noLeadReason,
        comment: noLeadReason === "OTRO" ? noLeadComment : undefined,
      });
      if (result.ok) {
        toast.success("Marcado como No Lead");
        setNoLeadComment("");
        router.refresh();
      } else toast.error(result.error);
    });
  }

  function handleRestoreLead() {
    if (!selected?.leadId) return;
    startTransition(async () => {
      const result = await classifyLeadCommercial({
        leadId: selected.leadId!,
        classification: "LEAD",
      });
      if (result.ok) {
        toast.success("Restaurado como Lead");
        router.refresh();
      } else toast.error(result.error);
    });
  }

  const unassigned = !selected?.leadAssignedToId;
  const ownsSelected = Boolean(
    selected && currentUserId && selected.leadAssignedToId === currentUserId
  );
  const canReply = Boolean(selected && (canReplyAll || ownsSelected));
  const canReturnToAI = canReturnAllToAI || ownsSelected;
  const sessionOpen = Boolean(selected?.withinSession || whatsappMock);
  const canSendFreeText = Boolean(canReply && sessionOpen);
  const canSendComposer = canSendFreeText;
  const canSendTemplates = Boolean(
    canReply &&
      selected &&
      selected.commercialClassification !== "NO_LEAD" &&
      approvedTemplates.length > 0
  );
  const awaitingCustomerReply = Boolean(
    canReply &&
      selected &&
      !selected.withinSession &&
      !whatsappMock
  );
  const leadLabel = selected
    ? displayName(selected.contactFirstName, selected.contactLastName)
    : "";

  const taskLeads: TaskLeadOption[] = selected?.leadId
    ? [{ id: selected.leadId, label: leadLabel }]
    : [];

  const contextPanel = selected ? (
    <ContextPanel
      selected={selected}
      canAssign={canAssign}
      canChangeStage={canChangeStage}
      assignableUsers={assignableUsers}
      currentUserName={currentUserName}
      onCreateTask={() => setTaskOpen(true)}
      onTake={handleTake}
      pending={pending}
      noLeadReason={noLeadReason}
      noLeadComment={noLeadComment}
      onNoLeadReasonChange={setNoLeadReason}
      onNoLeadCommentChange={setNoLeadComment}
      onMarkNoLead={handleMarkNoLead}
      onRestoreLead={handleRestoreLead}
    />
  ) : null;

  return (
    <TooltipProvider delayDuration={200}>
      <div className="flex h-[calc(100dvh-3.5rem)] min-h-0 flex-col overflow-hidden bg-zinc-50">
        {/* Top bar */}
        <div className="flex shrink-0 items-center justify-between gap-3 border-b border-border bg-white px-4 py-2.5">
          <div>
            <h1 className="text-base font-semibold text-zinc-900">Bandeja</h1>
            <p className="text-xs text-muted-foreground">
              Conversaciones comerciales de WhatsApp
            </p>
          </div>
          {whatsappMock && (
            <Tooltip>
              <TooltipTrigger asChild>
                <Badge
                  variant="outline"
                  className="border-amber-300 bg-amber-50 font-medium text-amber-800"
                >
                  Modo prueba
                </Badge>
              </TooltipTrigger>
              <TooltipContent>
                WhatsApp real todavía no está conectado.
              </TooltipContent>
            </Tooltip>
          )}
        </div>

        <div className="grid min-h-0 flex-1 grid-cols-1 overflow-hidden lg:grid-cols-[300px_minmax(0,1fr)_280px] xl:grid-cols-[320px_minmax(0,1fr)_300px]">
          {/* LEFT — list */}
          <aside
            className={cn(
              "min-h-0 flex-col border-r border-border bg-white",
              mobilePane === "list" ? "flex" : "hidden lg:flex"
            )}
          >
            <div className="shrink-0 space-y-2 border-b border-border p-3">
              <label className="sr-only" htmlFor="inbox-search">
                Buscar conversaciones
              </label>
              <input
                id="inbox-search"
                type="search"
                value={localSearch}
                onChange={(e) => setLocalSearch(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") pushFilter(filter);
                }}
                placeholder="Buscar conversaciones…"
                className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-zinc-400"
              />
              {canAssign && (
                <div className="flex flex-wrap gap-1">
                  {(
                    [
                      ["all", "Todas"],
                      ["unassigned", "Sin asignar"],
                      ["mine", "Mías"],
                      ["needs_attention", "Necesitan atención"],
                    ] as const
                  ).map(([key, label]) => (
                    <button
                      key={key}
                      type="button"
                      onClick={() => pushFilter(key)}
                      className={cn(
                        "rounded-md px-2 py-1 text-[11px] font-medium transition-colors",
                        filter === key
                          ? "bg-zinc-900 text-white"
                          : "bg-zinc-100 text-zinc-600 hover:bg-zinc-200"
                      )}
                    >
                      {label}
                    </button>
                  ))}
                  {assignableUsers.length > 0 && (
                    <select
                      aria-label="Filtrar por responsable"
                      className="rounded-md border border-input bg-background px-1.5 py-0.5 text-[11px]"
                      value={
                        filter !== "all" &&
                        filter !== "unassigned" &&
                        filter !== "mine" &&
                        filter !== "needs_attention"
                          ? filter
                          : ""
                      }
                      onChange={(e) =>
                        pushFilter(e.target.value || "all")
                      }
                    >
                      <option value="">Por responsable…</option>
                      {assignableUsers.map((u) => (
                        <option key={u.id} value={u.id}>
                          {u.fullName}
                        </option>
                      ))}
                    </select>
                  )}
                </div>
              )}
              <div className="flex flex-wrap gap-1">
                {(
                  [
                    ["all", "Todos"],
                    ["lead", "Leads"],
                    ["no_lead", "No Lead"],
                  ] as const
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => pushClassification(key)}
                    className={cn(
                      "rounded-md px-2 py-1 text-[11px] font-medium transition-colors",
                      classificationFilter === key
                        ? "bg-brand text-white"
                        : "bg-zinc-100 text-zinc-600 hover:bg-zinc-200"
                    )}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            <ScrollArea className="min-h-0 flex-1">
              {filtered.length === 0 ? (
                <p className="p-6 text-center text-sm text-muted-foreground">
                  {emptyCopy(filter)}
                </p>
              ) : (
                <ul className="divide-y divide-border">
                  {filtered.map((c) => {
                    const name = displayName(
                      c.contactFirstName,
                      c.contactLastName
                    );
                    const active = activeId === c.id;
                    return (
                      <li key={c.id}>
                        <button
                          type="button"
                          onClick={() => selectConversation(c.id)}
                          className={cn(
                            "w-full px-3 py-3 text-left transition-colors hover:bg-zinc-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-zinc-400",
                            active && "bg-zinc-100"
                          )}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <span className="truncate text-sm font-medium text-zinc-900">
                              {name}
                            </span>
                            <div className="flex shrink-0 items-center gap-1.5">
                              {c.unreadCount > 0 && (
                                <span className="flex h-5 min-w-5 items-center justify-center rounded-full bg-zinc-900 px-1 text-[10px] font-semibold text-white">
                                  {c.unreadCount}
                                </span>
                              )}
                              <span className="text-[11px] text-muted-foreground">
                                {formatListTime(c.lastMessageAt)}
                              </span>
                            </div>
                          </div>
                          <p className="mt-0.5 truncate text-xs text-muted-foreground">
                            {c.lastMessagePreview ?? "Sin mensajes"}
                          </p>
                          <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                            <span
                              className={cn(
                                "text-[10px] font-medium",
                                c.commercialClassification === "NO_LEAD"
                                  ? "text-zinc-500"
                                  : "text-brand"
                              )}
                            >
                              {
                                COMMERCIAL_CLASSIFICATION_LABELS[
                                  c.commercialClassification
                                ]
                              }
                            </span>
                            {c.needsHuman && (
                              <span className="text-[10px] font-medium text-amber-700">
                                Requiere revisión humana
                              </span>
                            )}
                            <span
                              className={cn(
                                "text-[11px]",
                                !c.leadAssignedToId
                                  ? "font-medium text-amber-700"
                                  : "text-muted-foreground"
                              )}
                            >
                              {!c.leadAssignedToId
                                ? "● Sin asignar"
                                : c.assigneeLabel}
                            </span>
                          </div>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </ScrollArea>
          </aside>

          {/* CENTER — chat */}
          <section
            className={cn(
              "min-h-0 flex-col bg-zinc-50/80",
              mobilePane === "chat" ? "flex" : "hidden lg:flex"
            )}
          >
            {selected ? (
              <>
                <header className="flex shrink-0 flex-col gap-3 border-b border-border bg-white px-3 py-3 sm:flex-row sm:items-start sm:justify-between sm:px-4">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        className="inline-flex size-11 shrink-0 items-center justify-center rounded-md text-zinc-600 hover:bg-zinc-100 lg:hidden"
                        aria-label="Volver a conversaciones"
                        onClick={() => setMobilePane("list")}
                      >
                        <ArrowLeft className="size-4" />
                      </button>
                      <div className="min-w-0">
                        <p className="truncate text-sm font-semibold text-zinc-900">
                          {displayName(
                            selected.contactFirstName,
                            selected.contactLastName
                          )}
                        </p>
                        <p className="text-xs text-muted-foreground">
                          {displayPhone(selected.contactPhone)}
                        </p>
                      </div>
                    </div>
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      <Badge variant="secondary" className="text-[10px]">
                        {CONVERSATION_MODE_LABELS[selected.mode]}
                      </Badge>
                      {selected.mode === "HUMAN_ACTIVE" &&
                        selected.attendedByLabel && (
                          <Badge variant="outline" className="text-[10px]">
                            Atendida por {selected.attendedByLabel}
                          </Badge>
                        )}
                      {selected.leadStage && (
                        <Badge variant="outline" className="text-[10px]">
                          {LEAD_STAGE_LABELS[selected.leadStage]}
                        </Badge>
                      )}
                      <Badge
                        variant="outline"
                        className={cn(
                          "text-[10px]",
                          selected.commercialClassification === "NO_LEAD" &&
                            "border-zinc-300 text-zinc-600"
                        )}
                      >
                        {
                          COMMERCIAL_CLASSIFICATION_LABELS[
                            selected.commercialClassification
                          ]
                        }
                      </Badge>
                      <Badge variant="outline" className="text-[10px]">
                        WhatsApp
                      </Badge>
                      {selected.needsHuman && (
                        <Badge
                          variant="outline"
                          className="border-amber-300 bg-amber-50 text-[10px] text-amber-800"
                        >
                          Requiere revisión humana
                        </Badge>
                      )}
                      {whatsappMock && (
                        <Badge
                          variant="outline"
                          className="border-amber-200 text-[10px] text-amber-700"
                        >
                          Modo prueba
                        </Badge>
                      )}
                    </div>
                  </div>
                  <div className="flex shrink-0 flex-wrap items-center justify-end gap-2">
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="lg:hidden"
                      onClick={() => {
                        setInfoOpen(true);
                        setMobilePane("info");
                      }}
                    >
                      <Info className="size-4" />
                      <span className="hidden sm:inline">Info</span>
                    </Button>
                    {selected.mode === "AI_ACTIVE" ? (
                      <Button
                        size="sm"
                        onClick={handleTake}
                        disabled={pending}
                      >
                        Tomar conversación
                      </Button>
                    ) : canReturnToAI ? (
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={handleReturnAI}
                        disabled={pending}
                      >
                        Activar IA
                      </Button>
                    ) : null}
                  </div>
                </header>

                <ScrollArea className="min-h-0 flex-1 px-3 py-4 sm:px-6">
                  <div className="mx-auto flex max-w-3xl flex-col gap-3">
                    {threadMessages.length === 0 ? (
                      <div className="mx-auto max-w-md py-10 text-center">
                        <p className="text-sm font-medium text-zinc-900">
                          Conversación WhatsApp lista
                        </p>
                        <p className="mt-1 text-sm text-muted-foreground">
                          {displayName(
                            selected.contactFirstName,
                            selected.contactLastName
                          )}{" "}
                          · {displayPhone(selected.contactPhone)}
                        </p>
                        <p className="mt-3 text-xs text-muted-foreground">
                          Canal WhatsApp · Escribí el primer mensaje desde el
                          CRM. No se marca como enviado hasta que el proveedor
                          confirme.
                        </p>
                        {!selected.withinSession && !whatsappMock ? (
                          <p className="mt-3 text-xs text-amber-700">
                            Sin ventana de 24h: enviá la plantilla de contacto
                            aprobada para iniciar. El texto libre se habilita
                            cuando el cliente responde.
                          </p>
                        ) : null}
                      </div>
                    ) : (
                      threadMessages.map((m) => {
                        const isContact = m.senderType === "CONTACT";
                        const isSystem = m.senderType === "SYSTEM";
                        const isAi = m.senderType === "AI";
                        if (isSystem) {
                          return (
                            <div
                              key={m.id}
                              className="mx-auto max-w-[90%] text-center text-[11px] text-muted-foreground"
                            >
                              {m.body}
                            </div>
                          );
                        }
                        return (
                          <div
                            key={m.id}
                            className={cn(
                              "flex max-w-[85%] flex-col gap-0.5 sm:max-w-[75%]",
                              isContact ? "items-start self-start" : "items-end self-end"
                            )}
                          >
                            <div
                              className={cn(
                                "rounded-2xl px-3.5 py-2 text-sm leading-relaxed",
                                isContact &&
                                  "rounded-bl-md bg-white text-zinc-900 shadow-sm ring-1 ring-zinc-200/80",
                                !isContact &&
                                  !isAi &&
                                  "rounded-br-md bg-zinc-900 text-white",
                                isAi &&
                                  "rounded-br-md bg-white text-zinc-900 shadow-sm ring-1 ring-zinc-300"
                              )}
                            >
                              {m.templateLabel ? (
                                <p className="mb-1 text-[11px] font-medium opacity-75">
                                  Plantilla · {m.templateLabel}
                                </p>
                              ) : null}
                              <p className="whitespace-pre-line break-words">{m.body}</p>
                            </div>
                            <div
                              className={cn(
                                "flex items-center gap-1.5 px-1 text-[10px] text-muted-foreground",
                                !isContact && "flex-row-reverse"
                              )}
                            >
                              <span>
                                {isAi
                                  ? "IA"
                                  : isContact
                                    ? "Cliente"
                                    : "Agente"}
                              </span>
                              <span>·</span>
                              <span>{formatMessageTime(m.createdAt)}</span>
                              {!isContact && statusHint(m.status) && (
                                <>
                                  <span>·</span>
                                  <span
                                    className={cn(
                                      m.status === "FAILED" && "text-red-600",
                                      m.simulated && m.status !== "FAILED" && "text-amber-700"
                                    )}
                                  >
                                    {m.simulated && m.status !== "FAILED"
                                      ? "Modo prueba: no salió por WhatsApp"
                                      : statusHint(m.status)}
                                  </span>
                                </>
                              )}
                            </div>
                            {m.status === "FAILED" && (
                              <Button
                                size="sm"
                                variant="outline"
                                className="mt-1 h-7 text-xs"
                                disabled={pending}
                                onClick={() => handleRetry(m.id)}
                              >
                                Reintentar
                              </Button>
                            )}
                          </div>
                        );
                      })
                    )}
                  </div>
                </ScrollArea>

                <footer className="shrink-0 border-t border-border bg-white p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:p-4">
                  <div className="mx-auto max-w-3xl">
                    {unassigned && canAssign && (
                      <div className="mb-3 flex flex-col gap-2 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900 sm:flex-row sm:items-center">
                        <span className="min-w-0 flex-1">
                          Asigná la conversación a un vendedor o tomala para
                          responder.
                        </span>
                        <Button
                          size="sm"
                          variant="outline"
                          className="h-9 shrink-0 border-amber-300 bg-white sm:h-7"
                          disabled={pending}
                          onClick={handleTake}
                        >
                          Tomar ahora
                        </Button>
                      </div>
                    )}
                    {!selected.withinSession && !whatsappMock && (
                      <div className="mb-3 space-y-2 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
                        <p>
                          Fuera de la ventana de 24h. El texto libre está
                          bloqueado hasta que el cliente responda.
                        </p>
                        {awaitingCustomerReply ? (
                          <p className="font-medium">
                            Esperando respuesta del cliente
                          </p>
                        ) : null}
                        {canReply && approvedTemplates.length === 0 ? (
                          <p>
                            No hay plantillas aprobadas configuradas. Pedile a
                            un administrador que las active.
                          </p>
                        ) : null}
                      </div>
                    )}
                    {canSendTemplates ? (
                      <div className="mb-2 flex flex-wrap items-center gap-2 text-xs">
                        <label className="sr-only" htmlFor="inbox-template">
                          Plantilla de WhatsApp
                        </label>
                        <select
                          id="inbox-template"
                          className="h-9 min-w-0 flex-1 rounded-md border border-border bg-white px-2 sm:h-8"
                          value={templateKey}
                          onChange={(e) =>
                            setTemplateKey(e.target.value as WhatsAppTemplateKey | "")
                          }
                          disabled={pending}
                        >
                          <option value="">Enviar plantilla aprobada…</option>
                          {approvedTemplates.map((t) => (
                            <option key={t.key} value={t.key}>
                              {t.label}
                            </option>
                          ))}
                        </select>
                        <Button
                          size="sm"
                          variant="outline"
                          className="h-9 sm:h-8"
                          disabled={pending || !templateKey}
                          onClick={handleSendTemplate}
                        >
                          Enviar plantilla
                        </Button>
                      </div>
                    ) : null}
                    <Textarea
                      value={draft}
                      onChange={(e) => setDraft(e.target.value)}
                      placeholder={
                        canSendFreeText
                          ? "Escribí un mensaje…"
                          : "Composer bloqueado — esperá respuesta del cliente o enviá la plantilla"
                      }
                      rows={2}
                      className="mb-2 resize-none"
                      disabled={!canSendFreeText}
                      aria-label="Mensaje"
                      onKeyDown={(e) => {
                        if (e.key === "Enter" && !e.shiftKey) {
                          e.preventDefault();
                          if (canSendComposer) handleSend();
                        }
                      }}
                    />
                    <div className="flex flex-wrap items-center gap-2">
                      <Button
                        size="sm"
                        onClick={() => handleSend()}
                        disabled={pending || !draft.trim() || !canSendComposer}
                      >
                        Enviar
                      </Button>
                      {selected.leadId && (
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => setTaskOpen(true)}
                        >
                          <Plus className="size-4" />
                          Crear tarea
                        </Button>
                      )}
                    </div>
                  </div>
                </footer>
              </>
            ) : (
              <div className="flex flex-1 flex-col items-center justify-center gap-2 text-muted-foreground">
                <MessageSquare className="size-8 opacity-40" />
                <p className="text-sm">Seleccioná una conversación</p>
              </div>
            )}
          </section>

          {/* RIGHT — context (desktop) */}
          <aside className="hidden min-h-0 flex-col overflow-hidden border-l border-border bg-white lg:flex">
            {selected ? (
              <ScrollArea className="min-h-0 flex-1">{contextPanel}</ScrollArea>
            ) : (
              <div className="flex flex-1 items-center justify-center p-6 text-center text-sm text-muted-foreground">
                El contexto del lead aparecerá acá
              </div>
            )}
          </aside>

          {/* Tablet/Mobile info overlay */}
          {selected && (infoOpen || mobilePane === "info") && (
            <div className="fixed inset-0 z-40 flex lg:hidden">
              <button
                type="button"
                className="absolute inset-0 bg-black/30"
                aria-label="Cerrar información"
                onClick={() => {
                  setInfoOpen(false);
                  setMobilePane("chat");
                }}
              />
              <div className="relative ml-auto flex h-full w-full max-w-sm flex-col bg-white shadow-xl">
                <div className="flex items-center gap-2 border-b border-border px-3 py-3">
                  <button
                    type="button"
                    className="rounded-md p-1 hover:bg-zinc-100"
                    aria-label="Volver al chat"
                    onClick={() => {
                      setInfoOpen(false);
                      setMobilePane("chat");
                    }}
                  >
                    <ArrowLeft className="size-4" />
                  </button>
                  <span className="text-sm font-semibold">Información</span>
                </div>
                <ScrollArea className="min-h-0 flex-1">{contextPanel}</ScrollArea>
              </div>
            </div>
          )}
        </div>

        {selected?.leadId && (
          <CreateTaskDialog
            open={taskOpen}
            onOpenChange={setTaskOpen}
            leads={taskLeads}
            assignees={
              taskAssignees.length > 0 ? taskAssignees : assignableUsers
            }
            fixedLeadId={selected.leadId}
            fixedAssigneeId={
              canAssign ? selected.leadAssignedToId : currentUserId
            }
            canChooseAssignee={canAssign}
          />
        )}
      </div>
    </TooltipProvider>
  );
}

function ContextPanel({
  selected,
  canAssign,
  canChangeStage,
  assignableUsers,
  currentUserName,
  onCreateTask,
  onTake,
  pending,
  noLeadReason,
  noLeadComment,
  onNoLeadReasonChange,
  onNoLeadCommentChange,
  onMarkNoLead,
  onRestoreLead,
}: {
  selected: InboxConversation;
  canAssign: boolean;
  canChangeStage: boolean;
  assignableUsers: InboxAssignableUser[];
  currentUserName: string | null;
  onCreateTask: () => void;
  onTake: () => void;
  pending: boolean;
  noLeadReason: NoLeadReason;
  noLeadComment: string;
  onNoLeadReasonChange: (value: NoLeadReason) => void;
  onNoLeadCommentChange: (value: string) => void;
  onMarkNoLead: () => void;
  onRestoreLead: () => void;
}) {
  const name = displayName(
    selected.contactFirstName,
    selected.contactLastName
  );

  return (
    <div className="space-y-5 p-4 text-sm">
      <section className="space-y-3">
        <h2 className="text-[11px] font-semibold tracking-wide text-muted-foreground uppercase">
          Información del lead
        </h2>
        <div>
          <p className="font-medium text-zinc-900">{name}</p>
          <p className="text-muted-foreground">
            {displayPhone(selected.contactPhone)}
          </p>
        </div>
        <dl className="space-y-2">
          {selected.zone && <InfoRow label="Zona">{selected.zone}</InfoRow>}
          <InfoRow label="Responsable">
            {canAssign && selected.leadId ? (
              <AssignLeadSelect
                leadId={selected.leadId}
                currentAssigneeId={selected.leadAssignedToId}
                options={assignableUsers}
                compact
                className="min-w-0"
              />
            ) : (
              <span>
                {selected.assigneeLabel ??
                  currentUserName ??
                  "Sin asignar"}
              </span>
            )}
          </InfoRow>
          {selected.leadStage && (
            <InfoRow label="Etapa">
              {canChangeStage && selected.leadId ? (
                <StageSelect
                  value={selected.leadStage}
                  disabled={pending}
                  leadId={selected.leadId}
                />
              ) : (
                LEAD_STAGE_LABELS[selected.leadStage]
              )}
            </InfoRow>
          )}
        </dl>
      </section>

      {selected.summary && (
        <section>
          <h2 className="mb-2 text-[11px] font-semibold tracking-wide text-muted-foreground uppercase">
            Resumen IA
          </h2>
          <p className="rounded-md bg-zinc-50 px-3 py-2 text-xs leading-relaxed text-zinc-700">
            {selected.summary}
          </p>
        </section>
      )}

      {(selected.familySummary ||
        selected.incomeTypeLabel ||
        selected.interestedProvider ||
        selected.quoteLabel) && (
        <section>
          <h2 className="mb-2 text-[11px] font-semibold tracking-wide text-muted-foreground uppercase">
            Cobertura
          </h2>
          <dl className="space-y-2">
            {selected.familySummary && (
              <InfoRow label="Grupo">{selected.familySummary}</InfoRow>
            )}
            {selected.incomeTypeLabel && (
              <InfoRow label="Ingreso">{selected.incomeTypeLabel}</InfoRow>
            )}
            {selected.interestedProvider && (
              <InfoRow label="Interés">{selected.interestedProvider}</InfoRow>
            )}
            {selected.quoteLabel && (
              <InfoRow label="Cotizado">{selected.quoteLabel}</InfoRow>
            )}
          </dl>
        </section>
      )}

      {selected.leadId && (
        <section>
          <h2 className="mb-2 text-[11px] font-semibold tracking-wide text-muted-foreground uppercase">
            Tareas
          </h2>
          {selected.pendingTasks.length === 0 ? (
            <p className="text-xs text-muted-foreground">Sin tareas pendientes</p>
          ) : (
            <ul className="space-y-2">
              {selected.pendingTasks.map((t) => (
                <li
                  key={t.id}
                  className="rounded-md border border-border px-3 py-2"
                >
                  <p className="text-sm font-medium text-zinc-900">{t.title}</p>
                  {t.dueAt && (
                    <p className="text-[11px] text-muted-foreground">
                      {formatTaskDue(t.dueAt)}
                    </p>
                  )}
                </li>
              ))}
            </ul>
          )}
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="mt-3 w-full"
            onClick={onCreateTask}
          >
            <Plus className="size-4" />
            Crear tarea
          </Button>
        </section>
      )}

      <section className="space-y-2 border-t border-border pt-4">
        <h2 className="text-[11px] font-semibold tracking-wide text-muted-foreground uppercase">
          Acciones
        </h2>
        {selected.leadId && (
          <Link
            href={`/admin/leads/${selected.leadId}`}
            className="flex items-center justify-between rounded-md border border-border px-3 py-2 text-sm font-medium text-zinc-900 hover:bg-zinc-50"
          >
            Ver ficha completa
            <ChevronRight className="size-4 text-muted-foreground" />
          </Link>
        )}
        {selected.leadId && selected.commercialClassification === "LEAD" && (
          <div className="space-y-2 rounded-md border border-border p-3">
            <p className="text-xs font-medium text-zinc-900">
              Marcar como No Lead
            </p>
            <label className="block text-[11px] text-muted-foreground">
              Motivo
              <select
                className="mt-1 w-full rounded-md border border-input bg-background px-2 py-1.5 text-sm text-zinc-900"
                value={noLeadReason}
                onChange={(e) =>
                  onNoLeadReasonChange(e.target.value as NoLeadReason)
                }
              >
                {NO_LEAD_REASONS.map((r) => (
                  <option key={r} value={r}>
                    {NO_LEAD_REASON_LABELS[r]}
                  </option>
                ))}
              </select>
            </label>
            {noLeadReason === "OTRO" && (
              <label className="block text-[11px] text-muted-foreground">
                Comentario
                <input
                  type="text"
                  value={noLeadComment}
                  onChange={(e) => onNoLeadCommentChange(e.target.value)}
                  className="mt-1 w-full rounded-md border border-input bg-background px-2 py-1.5 text-sm"
                  placeholder="Opcional"
                />
              </label>
            )}
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="w-full"
              disabled={pending}
              onClick={onMarkNoLead}
            >
              Confirmar No Lead
            </Button>
          </div>
        )}
        {selected.leadId && selected.commercialClassification === "NO_LEAD" && (
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="w-full"
            disabled={pending}
            onClick={onRestoreLead}
          >
            Restaurar como Lead
          </Button>
        )}
        {selected.mode === "AI_ACTIVE" && (
          <Button
            type="button"
            size="sm"
            className="w-full"
            disabled={pending}
            onClick={onTake}
          >
            Tomar conversación
          </Button>
        )}
        {selected.leadId && (
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="w-full"
            onClick={onCreateTask}
          >
            <Plus className="size-4" />
            Crear tarea
          </Button>
        )}
      </section>
    </div>
  );
}

function InfoRow({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div className="grid grid-cols-[88px_1fr] items-start gap-2">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="min-w-0 text-sm text-zinc-900">{children}</dd>
    </div>
  );
}

function StageSelect({
  value,
  leadId,
  disabled,
}: {
  value: LeadStage;
  leadId: string;
  disabled?: boolean;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  return (
    <div className="-mt-2">
      <label className="sr-only" htmlFor={`stage-${leadId}`}>
        Etapa del pipeline
      </label>
      <select
        id={`stage-${leadId}`}
        className="w-full rounded-md border border-input bg-background px-2 py-1.5 text-sm"
        value={value}
        disabled={disabled || pending}
        onChange={(e) => {
          const toStage = e.target.value as LeadStage;
          startTransition(async () => {
            const result = await changeStage({ leadId, toStage });
            if (result.ok) {
              toast.success(`Etapa: ${LEAD_STAGE_LABELS[toStage]}`);
              router.refresh();
            } else {
              toast.error(result.error);
            }
          });
        }}
      >
        {ACTIVE_PIPELINE_STAGES.map((s) => (
          <option key={s} value={s}>
            {LEAD_STAGE_LABELS[s]}
          </option>
        ))}
        <option value="LOST">{LEAD_STAGE_LABELS.LOST}</option>
      </select>
    </div>
  );
}
