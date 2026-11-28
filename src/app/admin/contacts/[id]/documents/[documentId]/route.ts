import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { contactDocuments } from "@/db/contact-records";
import { requireAuthOrThrow } from "@/lib/auth/require-auth";
import { authorizeContactWrite, contactViewer, UUID } from "@/services/contact-workspace";

export const runtime = "nodejs";
export async function GET(_: Request, { params }: { params: Promise<{ id: string; documentId: string }> }) {
  try {
    const viewer = await contactViewer(await requireAuthOrThrow());
    const { id, documentId } = await params;
    if (!UUID.test(id) || !UUID.test(documentId)) throw new Error();
    const file = await db.transaction(async tx => {
      const [row] = await tx.select().from(contactDocuments).where(and(eq(contactDocuments.id, documentId), eq(contactDocuments.contactId, id), eq(contactDocuments.organizationId, viewer.organizationId)));
      if (!row) throw new Error();
      await authorizeContactWrite(tx, viewer, id, row.leadId);
      return row;
    });
    return new Response(Buffer.from(file.contentBase64, "base64"), { headers: {
      "Content-Type": file.mime, "Content-Length": String(file.size),
      "Content-Disposition": `attachment; filename="documento"; filename*=UTF-8''${encodeURIComponent(file.name).replace(/'/g, "%27")}`,
      "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff", "Content-Security-Policy": "sandbox",
    } });
  } catch { return new Response("Archivo no disponible", { status: 404, headers: { "Cache-Control": "no-store" } }); }
}
