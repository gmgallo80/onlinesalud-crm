"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { formatDate as formatZonedDate } from "@/lib/datetime";
import {
  changeKbDocumentStatusAction,
  createKbCategoryAction,
  createKbDocumentAction,
  getKbDocumentDetailAction,
  updateKbDocumentAction,
} from "@/features/assistant/actions";
import {
  KB_STATUS_HELP,
  KB_STATUS_LABELS,
  canTransitionKbStatus,
  normalizeKbCategorySlug,
  summarizeKbDocuments,
  type KnowledgeDocStatus,
} from "@/features/assistant/kb-admin";

export type KbManagerCategory = {
  id: string;
  name: string;
  slug: string;
};

export type KbManagerDocument = {
  id: string;
  title: string;
  body: string;
  status: KnowledgeDocStatus;
  version: number;
  categoryId: string | null;
  updatedAt: string;
  fromSeed: boolean;
};

type VersionRow = {
  id: string;
  version: number;
  title: string;
  body: string;
  status: KnowledgeDocStatus;
  createdAt: string;
};

function formatDate(iso: string) {
  return formatZonedDate(iso) || iso;
}

function StatusBadge({ status }: { status: KnowledgeDocStatus }) {
  const variant =
    status === "ACTIVE"
      ? "default"
      : status === "ARCHIVED"
        ? "secondary"
        : "outline";
  return <Badge variant={variant}>{KB_STATUS_LABELS[status]}</Badge>;
}

export function KnowledgeBaseManager({
  documents: initialDocs,
  categories: initialCats,
  aiMode,
}: {
  documents: KbManagerDocument[];
  categories: KbManagerCategory[];
  aiMode: string;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<string | null>(null);

  const [query, setQuery] = useState("");
  const [filterCategory, setFilterCategory] = useState("all");
  const [filterStatus, setFilterStatus] = useState<"all" | KnowledgeDocStatus>(
    "all"
  );

  const [catOpen, setCatOpen] = useState(false);
  const [docCreateOpen, setDocCreateOpen] = useState(false);
  const [detailOpen, setDetailOpen] = useState(false);
  const [confirm, setConfirm] = useState<null | {
    kind: "ACTIVATE" | "ARCHIVE";
    documentId: string;
    expectedVersion: number;
  }>(null);

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState("");
  const [editBody, setEditBody] = useState("");
  const [editCategoryId, setEditCategoryId] = useState("");
  const [editVersion, setEditVersion] = useState(1);
  const [editStatus, setEditStatus] = useState<KnowledgeDocStatus>("DRAFT");
  const [fromSeed, setFromSeed] = useState(false);
  const [versions, setVersions] = useState<VersionRow[]>([]);
  const [viewingVersion, setViewingVersion] = useState<VersionRow | null>(null);

  const [newCatName, setNewCatName] = useState("");
  const [newCatSlug, setNewCatSlug] = useState("");
  const [newDocTitle, setNewDocTitle] = useState("");
  const [newDocBody, setNewDocBody] = useState("");
  const [newDocCategoryId, setNewDocCategoryId] = useState("");

  const summary = useMemo(
    () => summarizeKbDocuments(initialDocs),
    [initialDocs]
  );

  const catNameById = useMemo(() => {
    const m = new Map<string, string>();
    for (const c of initialCats) m.set(c.id, c.name);
    return m;
  }, [initialCats]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return initialDocs.filter((d) => {
      if (filterStatus !== "all" && d.status !== filterStatus) return false;
      if (filterCategory !== "all" && (d.categoryId ?? "") !== filterCategory) {
        return false;
      }
      if (!q) return true;
      const cat = d.categoryId ? (catNameById.get(d.categoryId) ?? "") : "";
      return (
        d.title.toLowerCase().includes(q) ||
        d.body.toLowerCase().includes(q) ||
        cat.toLowerCase().includes(q)
      );
    });
  }, [initialDocs, query, filterCategory, filterStatus, catNameById]);

  function refresh() {
    router.refresh();
  }

  function openDetail(doc: KbManagerDocument) {
    setSelectedId(doc.id);
    setEditTitle(doc.title);
    setEditBody(doc.body);
    setEditCategoryId(doc.categoryId ?? "");
    setEditVersion(doc.version);
    setEditStatus(doc.status);
    setFromSeed(doc.fromSeed);
    setVersions([]);
    setViewingVersion(null);
    setDetailOpen(true);
    setMsg(null);
    start(async () => {
      const res = await getKbDocumentDetailAction(doc.id);
      if (!res.ok) {
        setMsg(res.error);
        return;
      }
      setEditTitle(res.document.title);
      setEditBody(res.document.body);
      setEditCategoryId(res.document.categoryId ?? "");
      setEditVersion(res.document.version);
      setEditStatus(res.document.status);
      setVersions(res.versions);
    });
  }

  function requestStatusChange(next: KnowledgeDocStatus) {
    if (!selectedId) return;
    if (!canTransitionKbStatus(editStatus, next)) {
      setMsg(`Transición no permitida: ${editStatus} → ${next}`);
      return;
    }
    if (next === "ACTIVE") {
      setConfirm({
        kind: "ACTIVATE",
        documentId: selectedId,
        expectedVersion: editVersion,
      });
      return;
    }
    if (next === "ARCHIVED") {
      setConfirm({
        kind: "ARCHIVE",
        documentId: selectedId,
        expectedVersion: editVersion,
      });
      return;
    }
    applyStatus(selectedId, next, editVersion);
  }

  function applyStatus(
    documentId: string,
    status: KnowledgeDocStatus,
    expectedVersion: number
  ) {
    start(async () => {
      const res = await changeKbDocumentStatusAction({
        documentId,
        status,
        expectedVersion,
      });
      if (!res.ok) {
        setMsg(res.error);
        return;
      }
      setEditStatus(res.status!);
      setEditVersion(res.version!);
      setMsg("Estado actualizado");
      setConfirm(null);
      refresh();
      const detail = await getKbDocumentDetailAction(documentId);
      if (detail.ok) {
        setVersions(detail.versions);
        setEditVersion(detail.document.version);
        setEditStatus(detail.document.status);
      }
    });
  }

  return (
    <div className="space-y-4">
      <div className="space-y-1">
        <h2 className="text-lg font-semibold tracking-tight">Knowledge Base</h2>
        <p className="text-sm text-muted-foreground">
          Información autorizada que el Asistente IA puede utilizar para
          responder consultas.
        </p>
        <p className="text-sm text-foreground/80">
          {summary.total} documentos | {summary.draft} borradores |{" "}
          {summary.active} activos | {summary.archived} archivados
        </p>
        <p className="text-xs text-muted-foreground">
          Solo los documentos ACTIVOS pueden ser utilizados por el asistente.
          {aiMode === "OFF" ? (
            <>
              {" "}
              · Asistente IA: <span className="font-medium">Desactivado</span>
            </>
          ) : null}
        </p>
      </div>

      <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-end sm:justify-between">
        <div className="flex min-w-0 flex-1 flex-col gap-2 sm:flex-row sm:flex-wrap">
          <Input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Buscar documentos..."
            className="sm:max-w-xs"
            aria-label="Buscar documentos"
          />
          <select
            value={filterCategory}
            onChange={(e) => setFilterCategory(e.target.value)}
            className="h-9 rounded-md border border-input bg-background px-2 text-sm"
            aria-label="Filtrar por categoría"
          >
            <option value="all">Todas las categorías</option>
            {initialCats.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
          <select
            value={filterStatus}
            onChange={(e) =>
              setFilterStatus(e.target.value as "all" | KnowledgeDocStatus)
            }
            className="h-9 rounded-md border border-input bg-background px-2 text-sm"
            aria-label="Filtrar por estado"
          >
            <option value="all">Todos</option>
            <option value="DRAFT">Borrador</option>
            <option value="ACTIVE">Activo</option>
            <option value="ARCHIVED">Archivado</option>
          </select>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => {
              setNewCatName("");
              setNewCatSlug("");
              setCatOpen(true);
              setMsg(null);
            }}
          >
            + Nueva categoría
          </Button>
          <Button
            type="button"
            size="sm"
            onClick={() => {
              setNewDocTitle("");
              setNewDocBody("");
              setNewDocCategoryId("");
              setDocCreateOpen(true);
              setMsg(null);
            }}
          >
            + Nuevo documento
          </Button>
        </div>
      </div>

      {msg && (
        <p className="text-xs text-muted-foreground" role="status">
          {msg}
        </p>
      )}

      {/* Desktop table */}
      <Card className="hidden md:block">
        <CardContent className="p-0">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-border text-left text-xs text-muted-foreground">
                <th className="px-4 py-3 font-medium">Documento</th>
                <th className="px-4 py-3 font-medium">Categoría</th>
                <th className="px-4 py-3 font-medium">Estado</th>
                <th className="px-4 py-3 font-medium">Versión</th>
                <th className="px-4 py-3 font-medium">Última modificación</th>
                <th className="px-4 py-3 font-medium">Acciones</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((d) => (
                <tr
                  key={d.id}
                  className="border-b border-border/70 last:border-0 hover:bg-muted/40"
                >
                  <td className="px-4 py-3">
                    <button
                      type="button"
                      className="text-left font-medium text-foreground hover:underline"
                      onClick={() => openDetail(d)}
                    >
                      {d.title}
                    </button>
                    {d.fromSeed ? (
                      <p className="text-[11px] text-muted-foreground">
                        Documento inicial de Opciones de Salud
                      </p>
                    ) : null}
                  </td>
                  <td className="px-4 py-3 text-muted-foreground">
                    {d.categoryId
                      ? (catNameById.get(d.categoryId) ?? "—")
                      : "—"}
                  </td>
                  <td className="px-4 py-3">
                    <StatusBadge status={d.status} />
                  </td>
                  <td className="px-4 py-3 tabular-nums">v{d.version}</td>
                  <td className="px-4 py-3 text-muted-foreground">
                    {formatDate(d.updatedAt)}
                  </td>
                  <td className="px-4 py-3">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => openDetail(d)}
                    >
                      Ver / Editar
                    </Button>
                  </td>
                </tr>
              ))}
              {filtered.length === 0 && (
                <tr>
                  <td
                    colSpan={6}
                    className="px-4 py-8 text-center text-muted-foreground"
                  >
                    No hay documentos con estos filtros.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </CardContent>
      </Card>

      {/* Mobile cards */}
      <div className="space-y-3 md:hidden">
        {filtered.map((d) => (
          <Card key={d.id}>
            <CardHeader className="pb-2">
              <CardTitle className="text-base leading-snug">{d.title}</CardTitle>
              {d.fromSeed ? (
                <p className="text-[11px] font-normal text-muted-foreground">
                  Documento inicial de Opciones de Salud
                </p>
              ) : null}
            </CardHeader>
            <CardContent className="space-y-2 text-sm">
              <div className="flex flex-wrap items-center gap-2">
                <StatusBadge status={d.status} />
                <span className="text-muted-foreground">
                  {d.categoryId
                    ? (catNameById.get(d.categoryId) ?? "Sin categoría")
                    : "Sin categoría"}
                </span>
                <span className="tabular-nums text-muted-foreground">
                  v{d.version}
                </span>
              </div>
              <p className="text-xs text-muted-foreground">
                {formatDate(d.updatedAt)}
              </p>
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="w-full"
                onClick={() => openDetail(d)}
              >
                Ver / Editar
              </Button>
            </CardContent>
          </Card>
        ))}
        {filtered.length === 0 && (
          <p className="py-6 text-center text-sm text-muted-foreground">
            No hay documentos con estos filtros.
          </p>
        )}
      </div>

      {/* New category */}
      <Dialog open={catOpen} onOpenChange={setCatOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Nueva categoría</DialogTitle>
            <DialogDescription>
              Las categorías organizan los documentos de la Knowledge Base.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1.5">
              <Label htmlFor="kb-cat-name">Nombre</Label>
              <Input
                id="kb-cat-name"
                value={newCatName}
                onChange={(e) => {
                  const name = e.target.value;
                  setNewCatName(name);
                  setNewCatSlug((prev) =>
                    !prev || prev === normalizeKbCategorySlug(newCatName)
                      ? normalizeKbCategorySlug(name)
                      : prev
                  );
                }}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="kb-cat-slug">Slug</Label>
              <Input
                id="kb-cat-slug"
                value={newCatSlug}
                onChange={(e) =>
                  setNewCatSlug(normalizeKbCategorySlug(e.target.value))
                }
              />
            </div>
          </div>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setCatOpen(false)}
            >
              Cancelar
            </Button>
            <Button
              type="button"
              disabled={pending}
              onClick={() => {
                start(async () => {
                  const res = await createKbCategoryAction({
                    name: newCatName,
                    slug: newCatSlug,
                  });
                  if (!res.ok) {
                    setMsg(res.error);
                    return;
                  }
                  setCatOpen(false);
                  setMsg("Categoría creada");
                  refresh();
                });
              }}
            >
              Crear categoría
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* New document */}
      <Dialog open={docCreateOpen} onOpenChange={setDocCreateOpen}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>Nuevo documento</DialogTitle>
            <DialogDescription>
              Se crea como borrador. Solo los documentos activos alimentan al
              asistente.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1.5">
              <Label htmlFor="kb-new-title">Título</Label>
              <Input
                id="kb-new-title"
                value={newDocTitle}
                onChange={(e) => setNewDocTitle(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="kb-new-cat">Categoría</Label>
              <select
                id="kb-new-cat"
                value={newDocCategoryId}
                onChange={(e) => setNewDocCategoryId(e.target.value)}
                className="flex h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
              >
                <option value="">Sin categoría</option>
                {initialCats.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="kb-new-body">Contenido</Label>
              <textarea
                id="kb-new-body"
                rows={10}
                value={newDocBody}
                onChange={(e) => setNewDocBody(e.target.value)}
                className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
              />
            </div>
            <p className="text-xs text-muted-foreground">
              Estado inicial: <strong>Borrador</strong> (no se puede crear
              activo por defecto).
            </p>
          </div>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setDocCreateOpen(false)}
            >
              Cancelar
            </Button>
            <Button
              type="button"
              disabled={pending}
              onClick={() => {
                start(async () => {
                  const res = await createKbDocumentAction({
                    title: newDocTitle,
                    body: newDocBody,
                    categoryId: newDocCategoryId || undefined,
                    status: "DRAFT",
                  });
                  if (!res.ok) {
                    setMsg(res.error);
                    return;
                  }
                  setDocCreateOpen(false);
                  setMsg("Documento creado");
                  refresh();
                });
              }}
            >
              Crear documento
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Detail / edit */}
      <Dialog open={detailOpen} onOpenChange={setDetailOpen}>
        <DialogContent className="max-w-3xl">
          <DialogHeader>
            <DialogTitle>Documento</DialogTitle>
            <DialogDescription>{KB_STATUS_HELP[editStatus]}</DialogDescription>
          </DialogHeader>

          {fromSeed ? (
            <div className="rounded-md border border-border bg-muted/40 px-3 py-2 text-xs text-muted-foreground">
              <p className="font-medium text-foreground">
                Documento inicial de Opciones de Salud
              </p>
              <p>
                Al modificar este documento manualmente, futuras ejecuciones del
                importador no sobrescribirán tus cambios automáticamente.
              </p>
            </div>
          ) : null}

          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
              <StatusBadge status={editStatus} />
              <span className="tabular-nums">v{editVersion}</span>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="kb-edit-title">Título</Label>
              <Input
                id="kb-edit-title"
                value={editTitle}
                onChange={(e) => setEditTitle(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="kb-edit-cat">Categoría</Label>
              <select
                id="kb-edit-cat"
                value={editCategoryId}
                onChange={(e) => setEditCategoryId(e.target.value)}
                className="flex h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
              >
                <option value="">Sin categoría</option>
                {initialCats.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="kb-edit-body">Contenido</Label>
              <textarea
                id="kb-edit-body"
                rows={14}
                value={editBody}
                onChange={(e) => setEditBody(e.target.value)}
                className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm leading-relaxed"
              />
              <p className="text-[11px] text-muted-foreground">
                No hay campo de fuente separado en el modelo. Las URLs incluidas
                en el texto forman parte del contenido.
              </p>
            </div>

            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                disabled={pending || !selectedId}
                onClick={() => {
                  if (!selectedId) return;
                  start(async () => {
                    const res = await updateKbDocumentAction({
                      documentId: selectedId,
                      title: editTitle,
                      body: editBody,
                      categoryId: editCategoryId || null,
                      expectedVersion: editVersion,
                    });
                    if (!res.ok) {
                      setMsg(res.error);
                      return;
                    }
                    setEditVersion(res.version!);
                    setMsg("Cambios guardados");
                    refresh();
                    const detail = await getKbDocumentDetailAction(selectedId);
                    if (detail.ok) setVersions(detail.versions);
                  });
                }}
              >
                Guardar cambios
              </Button>
              {canTransitionKbStatus(editStatus, "ACTIVE") &&
                editStatus !== "ACTIVE" && (
                  <Button
                    type="button"
                    variant="outline"
                    disabled={pending}
                    onClick={() => requestStatusChange("ACTIVE")}
                  >
                    Activar
                  </Button>
                )}
              {canTransitionKbStatus(editStatus, "DRAFT") &&
                editStatus !== "DRAFT" && (
                  <Button
                    type="button"
                    variant="outline"
                    disabled={pending}
                    onClick={() => requestStatusChange("DRAFT")}
                  >
                    Volver a borrador
                  </Button>
                )}
              {canTransitionKbStatus(editStatus, "ARCHIVED") &&
                editStatus !== "ARCHIVED" && (
                  <Button
                    type="button"
                    variant="outline"
                    disabled={pending}
                    onClick={() => requestStatusChange("ARCHIVED")}
                  >
                    Archivar
                  </Button>
                )}
            </div>

            <div className="space-y-2 border-t border-border pt-4">
              <h3 className="text-sm font-medium">Historial de versiones</h3>
              {versions.length === 0 ? (
                <p className="text-xs text-muted-foreground">Cargando…</p>
              ) : (
                <ul className="max-h-48 space-y-1 overflow-y-auto text-xs">
                  {versions.map((v) => (
                    <li
                      key={v.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded border border-border px-2 py-1.5"
                    >
                      <span>
                        v{v.version} · {KB_STATUS_LABELS[v.status]} ·{" "}
                        {formatDate(v.createdAt)}
                      </span>
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        className="h-7"
                        onClick={() => setViewingVersion(v)}
                      >
                        Ver
                      </Button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* View historical version (read-only) */}
      <Dialog
        open={Boolean(viewingVersion)}
        onOpenChange={(open) => {
          if (!open) setViewingVersion(null);
        }}
      >
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>
              Versión {viewingVersion ? `v${viewingVersion.version}` : ""}
            </DialogTitle>
            <DialogDescription>
              Solo lectura. La restauración de versiones no está disponible en
              esta versión.
            </DialogDescription>
          </DialogHeader>
          {viewingVersion ? (
            <div className="space-y-2 text-sm">
              <p className="font-medium">{viewingVersion.title}</p>
              <StatusBadge status={viewingVersion.status} />
              <pre className="max-h-[50vh] overflow-auto whitespace-pre-wrap rounded-md border border-border bg-muted/30 p-3 text-xs leading-relaxed">
                {viewingVersion.body}
              </pre>
            </div>
          ) : null}
        </DialogContent>
      </Dialog>

      {/* Confirm activate / archive */}
      <Dialog
        open={Boolean(confirm)}
        onOpenChange={(open) => {
          if (!open) setConfirm(null);
        }}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>
              {confirm?.kind === "ACTIVATE"
                ? "¿Activar este documento?"
                : "¿Archivar este documento?"}
            </DialogTitle>
            <DialogDescription>
              {confirm?.kind === "ACTIVATE"
                ? "Su contenido podrá ser utilizado por el Asistente IA. Esto no activa el asistente (AI_MODE)."
                : "Dejará de estar disponible para el Asistente IA."}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setConfirm(null)}
            >
              Cancelar
            </Button>
            <Button
              type="button"
              disabled={pending || !confirm}
              onClick={() => {
                if (!confirm) return;
                applyStatus(
                  confirm.documentId,
                  confirm.kind === "ACTIVATE" ? "ACTIVE" : "ARCHIVED",
                  confirm.expectedVersion
                );
              }}
            >
              Confirmar
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
