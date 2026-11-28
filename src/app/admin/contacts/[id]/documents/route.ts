import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { db } from "@/db";
import { activities } from "@/db/schema";
import { contactDocuments } from "@/db/contact-records";
import { requireAuthOrThrow } from "@/lib/auth/require-auth";
import { authorizeContactWrite, contactViewer, UUID } from "@/services/contact-workspace";
import { DOCUMENT_CATEGORIES, documentMime, MAX_DOCUMENT_SIZE } from "@/features/contacts/record-validation";

export const runtime = "nodejs";
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  // Multipart routes do not inherit Server Action CSRF checks.
  const origin = request.headers.get("origin");
  if (!origin || origin !== new URL(request.url).origin) return Response.json({ message: "Origen no autorizado." }, { status: 403 });
  try {
    const viewer = await contactViewer(await requireAuthOrThrow());
    const { id } = await params;
    if (!UUID.test(id)) return Response.json({ message: "Contacto inválido." }, { status: 400 });
    const reader = request.body?.getReader();
    if (!reader) return Response.json({ message: "Falta el archivo." }, { status: 400 });
    let size = 0;
    const chunks: Uint8Array[] = [];
    while (true) {
      const { value, done } = await reader.read(); if (done) break;
      size += value.length;
      if (size > MAX_DOCUMENT_SIZE + 64 * 1024) { await reader.cancel(); return Response.json({ message: "El archivo supera los 5 MB." }, { status: 413 }); }
      chunks.push(value);
    }
    const form = await new Response(Buffer.concat(chunks), { headers: { "Content-Type": request.headers.get("content-type") ?? "" } }).formData();
    const file = form.get("file");
    const category = String(form.get("category") ?? "");
    const leadId = String(form.get("leadId") ?? "") || null;
    const recordId = String(form.get("requestId") ?? randomUUID());
    if (!(file instanceof File) || !file.size || file.size > MAX_DOCUMENT_SIZE || !UUID.test(recordId) ||
      !(DOCUMENT_CATEGORIES as readonly string[]).includes(category)) return Response.json({ message: "Revisá el archivo y la categoría. Máximo 5 MB." }, { status: 400 });
    const bytes = Buffer.from(await file.arrayBuffer());
    const mime = documentMime(bytes);
    if (!mime) return Response.json({ message: "Solo se admiten archivos PDF, JPG o PNG." }, { status: 400 });
    const name = file.name.replace(/[\x00-\x1f\x7f/\\]/g, "_").slice(0, 180) || "documento";
    await db.transaction(async tx => {
      await authorizeContactWrite(tx, viewer, id, leadId);
      const inserted = await tx.insert(contactDocuments).values({ id: recordId, organizationId: viewer.organizationId, contactId: id, leadId,
        name, category, mime, size: bytes.length, contentBase64: bytes.toString("base64"), authorId: viewer.id }).onConflictDoNothing().returning({ id: contactDocuments.id });
      if (inserted.length) await tx.insert(activities).values({ organizationId: viewer.organizationId, contactId: id, leadId, actorUserId: viewer.id,
        type: "contact_document_uploaded", description: "Documentación privada agregada", metadata: { documentId: recordId } });
    });
    revalidatePath(`/admin/contacts/${id}`);
    return Response.json({ message: "Archivo guardado." });
  } catch { return Response.json({ message: "No se pudo guardar. Revisá tu acceso y volvé a intentar." }, { status: 400 }); }
}
