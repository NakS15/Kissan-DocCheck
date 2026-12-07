import { NextResponse } from "next/server";
import { apiError } from "@/lib/http/apiError";
import { requireActor } from "@/lib/auth/requireActor";
import { prisma } from "@/lib/db";
import { findCaseForOrganization } from "@/lib/cases/caseScope";

type RouteContext = { params: Promise<{ caseId: string }> };

export async function GET(_request: Request, context: RouteContext) {
  try {
    const actor = await requireActor();
    const { caseId } = await context.params;
    const caseRecord = await findCaseForOrganization(
      ({ where }) =>
        prisma.case.findFirst({
          where,
          include: {
            farmer: { select: { displayName: true, village: true } },
            documents: {
              select: { id: true, type: true, uploadedAt: true, purgeAfter: true },
              orderBy: { uploadedAt: "desc" },
            },
          },
        }),
      caseId,
      actor.organisationId,
      actor.farmerId,
    );

    if (!caseRecord) return NextResponse.json({ error: "Case not found." }, { status: 404 });

    if (caseRecord.documents.length) {
      await prisma.auditLog.createMany({
        data: caseRecord.documents.map((document) => ({
          organisationId: actor.organisationId,
          actorUserId: actor.id,
          action: "DOCUMENT_METADATA_READ",
          resourceType: "UploadedDocument",
          resourceId: document.id,
        })),
      });
    }

    return NextResponse.json({ case: caseRecord });
  } catch (error) {
    return apiError(error);
  }
}
