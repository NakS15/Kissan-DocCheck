import { NextResponse } from "next/server";
import { z } from "zod";
import { apiError } from "@/lib/http/apiError";
import { requireActor, requireOperator } from "@/lib/auth/requireActor";
import { prisma } from "@/lib/db";
import { findCaseForOrganization } from "@/lib/cases/caseScope";
import { assertNoFullAadhaar } from "@/lib/security/aadhaarGuard";
import { assertSameOrigin } from "@/lib/security/sameOrigin";
import { readBodyLimited } from "@/lib/http/readBodyLimited";
import { DocumentExtraction } from "@/lib/schemas/documents";
import { PMFBY_MAHARASHTRA_CONFIG } from "@/lib/checks/config/pmfby-maharashtra-2026-12-06";
import { runChecks, type ConfirmedDocument } from "@/lib/checks/runChecks";
import { recordCalibrationOutcomes } from "@/lib/checks/calibration";

type RouteContext = { params: Promise<{ caseId: string }> };
const requestSchema = z.object({ calibrationOptIn: z.boolean().default(false) }).strict();

export async function POST(request: Request, context: RouteContext) {
  try {
    assertSameOrigin(request);
    const actor = await requireActor();
    requireOperator(actor);
    const { caseId } = await context.params;
    const bodyBytes = await readBodyLimited(request, 4_096);
    let body: unknown = {};
    if (bodyBytes.byteLength > 0) {
      try {
        body = JSON.parse(new TextDecoder().decode(bodyBytes)) as unknown;
      } catch {
        return NextResponse.json({ error: "Check options are invalid." }, { status: 400 });
      }
    }
    const parsedBody = requestSchema.safeParse(body);
    if (!parsedBody.success) {
      return NextResponse.json({ error: "Check options are invalid." }, { status: 400 });
    }

    const caseRecord = await findCaseForOrganization(
      ({ where }) => prisma.case.findFirst({
        where: { ...where, farmer: { is: { organisationId: actor.organisationId, consents: { some: { withdrawnAt: null } } } } },
        select: { id: true },
      }),
      caseId,
      actor.organisationId,
    );
    if (!caseRecord) return NextResponse.json({ error: "Case not found or consent is not active." }, { status: 404 });
    const outcome = await prisma.$transaction(async (transaction) => {
      const lockedCases = await transaction.$queryRaw<{ lossOccurredAt: Date | null }[]>`
        SELECT "lossOccurredAt" FROM "cases" WHERE "id" = ${caseRecord.id} FOR UPDATE
      `;
      if (!lockedCases[0]) return null;
      const documents = await transaction.uploadedDocument.findMany({
        where: { caseId: caseRecord.id },
        include: { extraction: { select: { confirmedFieldsJson: true, confirmedAt: true } } },
        orderBy: { uploadedAt: "asc" },
      });
      if (documents.length === 0 || documents.some(
        (document) => !document.extraction?.confirmedAt || !document.extraction.confirmedFieldsJson,
      )) return { missingConfirmations: true as const };

      const confirmedDocuments: ConfirmedDocument[] = documents.map((document) => {
        const parsed = DocumentExtraction.safeParse(document.extraction?.confirmedFieldsJson);
        if (!parsed.success || parsed.data.documentType !== document.type) {
          throw new Error(`Confirmed extraction for document ${document.id} is invalid.`);
        }
        assertNoFullAadhaar(parsed.data);
        return { documentId: document.id, type: document.type, extraction: parsed.data };
      });
      const results = runChecks(confirmedDocuments, PMFBY_MAHARASHTRA_CONFIG, {
        serverNow: new Date(),
        lossOccurredAt: lockedCases[0].lossOccurredAt,
      });
      await transaction.auditLog.createMany({
        data: documents.map((document) => ({
          organisationId: actor.organisationId,
          actorUserId: actor.id,
          action: "DOCUMENT_EXTRACTION_READ",
          resourceType: "UploadedDocument",
          resourceId: document.id,
        })),
      });
      const saved = await transaction.checkRun.create({
        data: {
          caseId: caseRecord.id,
          results,
          configVersion: PMFBY_MAHARASHTRA_CONFIG.version,
          lossOccurredAtSnapshot: lockedCases[0].lossOccurredAt,
        },
      });
      await transaction.auditLog.create({
        data: {
          organisationId: actor.organisationId,
          actorUserId: actor.id,
          action: "CHECK_RUN_CREATED",
          resourceType: "Case",
          resourceId: caseRecord.id,
          metadata: {
            configVersion: PMFBY_MAHARASHTRA_CONFIG.version,
            resultCount: results.length,
          },
        },
      });
      return { checkRun: saved, results };
    });
    if (!outcome) return NextResponse.json({ error: "Case not found." }, { status: 404 });
    if ("missingConfirmations" in outcome) {
      return NextResponse.json({ error: "Confirm every uploaded document before running checks." }, { status: 409 });
    }

    await recordCalibrationOutcomes(
      outcome.results,
      parsedBody.data.calibrationOptIn,
      prisma.calibrationOutcome,
    );

    return NextResponse.json({
      checkRun: outcome.checkRun,
      verifiedOn: PMFBY_MAHARASHTRA_CONFIG.verifiedOn,
      sourceUrls: PMFBY_MAHARASHTRA_CONFIG.sourceUrls,
      reportingHelpline: PMFBY_MAHARASHTRA_CONFIG.reportingHelpline,
    }, { status: 201 });
  } catch (error) {
    return apiError(error);
  }
}
