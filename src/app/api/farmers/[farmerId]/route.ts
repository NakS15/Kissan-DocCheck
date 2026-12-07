import { NextResponse } from "next/server";
import { apiError } from "@/lib/http/apiError";
import { requireActor, requireAdmin } from "@/lib/auth/requireActor";
import { prisma } from "@/lib/db";
import { deleteEncryptedFile } from "@/lib/storage/encryptedLocalStorage";
import { assertSameOrigin } from "@/lib/security/sameOrigin";

type RouteContext = { params: Promise<{ farmerId: string }> };

export async function DELETE(request: Request, context: RouteContext) {
  try {
    assertSameOrigin(request);
    const actor = await requireActor();
    requireAdmin(actor);
    const { farmerId } = await context.params;

    const farmer = await prisma.farmer.findFirst({
      where: { id: farmerId, organisationId: actor.organisationId },
      select: {
        id: true,
        cases: { select: { documents: { select: { id: true, storageKey: true } } } },
      },
    });
    if (!farmer) return NextResponse.json({ error: "Farmer not found." }, { status: 404 });

    const documents = farmer.cases.flatMap((caseRecord) => caseRecord.documents);
    for (const document of documents) {
      await deleteEncryptedFile(document.storageKey);
    }

    await prisma.$transaction(async (transaction) => {
      if (documents.length) {
        await transaction.auditLog.createMany({
          data: documents.map((document) => ({
            organisationId: actor.organisationId,
            actorUserId: actor.id,
            action: "DOCUMENT_DELETED",
            resourceType: "UploadedDocument",
            resourceId: document.id,
          })),
        });
      }
      await transaction.farmer.delete({ where: { id: farmer.id } });
      await transaction.auditLog.create({
        data: {
          organisationId: actor.organisationId,
          actorUserId: actor.id,
          action: "FARMER_DATA_DELETED",
          resourceType: "Farmer",
          resourceId: farmer.id,
        },
      });
    });

    return NextResponse.json({ deleted: true });
  } catch (error) {
    return apiError(error);
  }
}
