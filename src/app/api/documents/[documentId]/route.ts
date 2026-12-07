import { NextResponse } from "next/server";
import { apiError } from "@/lib/http/apiError";
import { requireActor } from "@/lib/auth/requireActor";
import { prisma } from "@/lib/db";
import { caseOrganizationScope } from "@/lib/cases/caseScope";
import { readEncryptedFile } from "@/lib/storage/encryptedLocalStorage";

type RouteContext = { params: Promise<{ documentId: string }> };

export async function GET(_request: Request, context: RouteContext) {
  try {
    const actor = await requireActor();
    const { documentId } = await context.params;
    const document = await prisma.uploadedDocument.findFirst({
      where: {
        id: documentId,
        case: caseOrganizationScope(actor.organisationId, actor.farmerId),
      },
      select: { id: true, type: true, storageKey: true },
    });
    if (!document) return NextResponse.json({ error: "Document not found." }, { status: 404 });

    await prisma.auditLog.create({
      data: {
        organisationId: actor.organisationId,
        actorUserId: actor.id,
        action: "DOCUMENT_CONTENT_READ",
        resourceType: "UploadedDocument",
        resourceId: document.id,
      },
    });

    const bytes = await readEncryptedFile(document.storageKey);
    return new Response(new Uint8Array(bytes), {
      headers: {
        "Content-Type": "image/jpeg",
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error) {
    return apiError(error);
  }
}
