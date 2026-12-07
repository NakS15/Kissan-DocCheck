import { NextResponse } from "next/server";
import { z } from "zod";
import { apiError } from "@/lib/http/apiError";
import { requireActor, requireOperator } from "@/lib/auth/requireActor";
import { prisma } from "@/lib/db";
import { assertNoFullAadhaar } from "@/lib/security/aadhaarGuard";
import { assertSameOrigin } from "@/lib/security/sameOrigin";
import { readBodyLimited } from "@/lib/http/readBodyLimited";
import {
  AadhaarMaskedExtraction,
  BankPassbookExtraction,
  LandRecord712Extraction,
  PolicyReceiptExtraction,
  SowingDeclarationExtraction,
} from "@/lib/schemas/documents";

type RouteContext = { params: Promise<{ documentId: string }> };

const extractionSchemas = {
  AADHAAR_MASKED: AadhaarMaskedExtraction,
  BANK_PASSBOOK: BankPassbookExtraction,
  LAND_RECORD_7_12: LandRecord712Extraction,
  PMFBY_POLICY_RECEIPT: PolicyReceiptExtraction,
  SOWING_DECLARATION: SowingDeclarationExtraction,
} as const;

const bodySchema = z.object({ confirmedFields: z.unknown() }).strict();

export async function PUT(request: Request, context: RouteContext) {
  try {
    assertSameOrigin(request);
    const actor = await requireActor();
    requireOperator(actor);
    const { documentId } = await context.params;
    let body: unknown;
    try {
      const bodyBytes = await readBodyLimited(request, 32_768);
      body = JSON.parse(new TextDecoder().decode(bodyBytes)) as unknown;
    } catch {
      return NextResponse.json({ error: "The confirmation data is invalid." }, { status: 400 });
    }
    const parsedBody = bodySchema.safeParse(body);
    if (!parsedBody.success) {
      return NextResponse.json({ error: "The confirmation data is invalid." }, { status: 400 });
    }

    const document = await prisma.uploadedDocument.findFirst({
      where: {
        id: documentId,
        case: {
          is: {
            farmer: {
              is: {
                organisationId: actor.organisationId,
                consents: { some: { withdrawnAt: null } },
              },
            },
          },
        },
      },
      select: { id: true, type: true, caseId: true },
    });
    if (!document) return NextResponse.json({ error: "Document not found or consent is not active." }, { status: 404 });

    const schema = extractionSchemas[document.type];
    const confirmedFields = schema.safeParse(parsedBody.data.confirmedFields);
    if (!confirmedFields.success || confirmedFields.data.documentType !== document.type) {
      return NextResponse.json({ error: "Review every field and correct invalid values." }, { status: 400 });
    }
    assertNoFullAadhaar(confirmedFields.data);

    const envelope = {
      extraction: confirmedFields.data,
      unreadableReason: null,
      modelId: "human-confirmed",
      promptVersion: "manual-review.v1",
      needsHumanReview: false,
    };
    const confirmedAt = new Date();
    const saved = await prisma.$transaction(async (transaction) => {
      const extraction = await transaction.extractionRecord.upsert({
        where: { documentId: document.id },
        create: {
          documentId: document.id,
          caseId: document.caseId,
          envelopeJson: envelope,
          confirmedFieldsJson: confirmedFields.data,
          confirmedBy: actor.id,
          confirmedAt,
        },
        update: {
          envelopeJson: envelope,
          confirmedFieldsJson: confirmedFields.data,
          confirmedBy: actor.id,
          confirmedAt,
        },
        select: { confirmedAt: true },
      });
      await transaction.auditLog.create({
        data: {
          organisationId: actor.organisationId,
          actorUserId: actor.id,
          action: "DOCUMENT_EXTRACTION_CONFIRMED",
          resourceType: "UploadedDocument",
          resourceId: document.id,
          metadata: { documentType: document.type },
        },
      });
      return extraction;
    });

    return NextResponse.json({ confirmedAt: saved.confirmedAt });
  } catch (error) {
    return apiError(error);
  }
}
