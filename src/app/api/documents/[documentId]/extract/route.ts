import { NextResponse } from "next/server";
import { Prisma } from "@/generated/prisma/client";
import { apiError } from "@/lib/http/apiError";
import { requireActor, requireOperator } from "@/lib/auth/requireActor";
import { prisma } from "@/lib/db";
import { assertSameOrigin } from "@/lib/security/sameOrigin";
import { assertNoFullAadhaar } from "@/lib/security/aadhaarGuard";
import { readEncryptedFile } from "@/lib/storage/encryptedLocalStorage";
import { createVisionProvider } from "@/lib/ai/provider";
import { AiProviderError } from "@/lib/ai/providerError";
import { extractDocument } from "@/lib/ai/extractDocument";

type RouteContext = { params: Promise<{ documentId: string }> };

function usageData(
  usage: {
    provider: string;
    modelId: string;
    inputTokens: number;
    outputTokens: number;
    costMicros: number;
    durationMs: number;
    attempts: number;
    outcome: string;
  },
) {
  return {
    provider: usage.provider,
    modelId: usage.modelId,
    inputTokens: usage.inputTokens,
    outputTokens: usage.outputTokens,
    costMicros: BigInt(usage.costMicros),
    durationMs: usage.durationMs,
    attempts: usage.attempts,
    outcome: usage.outcome,
  };
}

export async function POST(request: Request, context: RouteContext) {
  try {
    assertSameOrigin(request);
    const actor = await requireActor();
    requireOperator(actor);
    if (process.env.DOCHECK_AI_PROVIDER === "manual") {
      return NextResponse.json({ error: "Image extraction is disabled. Enter fields manually." }, { status: 503 });
    }
    const { documentId } = await context.params;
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
      select: {
        id: true,
        type: true,
        storageKey: true,
        caseId: true,
        extraction: { select: { confirmedAt: true } },
      },
    });
    if (!document) return NextResponse.json({ error: "Document not found or consent is not active." }, { status: 404 });
    if (document.extraction?.confirmedAt) {
      return NextResponse.json({ error: "Confirmed fields must be edited, not re-extracted." }, { status: 409 });
    }

    await prisma.auditLog.create({
      data: {
        organisationId: actor.organisationId,
        actorUserId: actor.id,
        action: "DOCUMENT_CONTENT_READ",
        resourceType: "UploadedDocument",
        resourceId: document.id,
        metadata: { operation: "AI_EXTRACTION" },
      },
    });

    const imageBytes = await readEncryptedFile(document.storageKey);
    const provider = createVisionProvider();
    let extractionResult;
    const extractionStartedAt = performance.now();
    try {
      extractionResult = await extractDocument(document.type, new Uint8Array(imageBytes), provider);
    } catch (error) {
      if (error instanceof AiProviderError) {
        console.error("Document extraction provider failed:", error.message);
        await prisma.aiUsageLog.create({
          data: {
            provider: provider.id,
            modelId: provider.modelId,
            durationMs: Math.max(0, Math.round(performance.now() - extractionStartedAt)),
            outcome: "PROVIDER_ERROR",
          },
        });
      }
      throw error;
    }

    assertNoFullAadhaar(extractionResult.envelope);
    await prisma.aiUsageLog.create({ data: usageData(extractionResult.usage) });
    const envelopeJson = extractionResult.envelope;
    const sourceRegionsJson = extractionResult.sourceRegions;
    const extraction = await prisma.$transaction(async (transaction) => {
      const saved = await transaction.extractionRecord.upsert({
        where: { documentId: document.id },
        create: {
          documentId: document.id,
          caseId: document.caseId,
          envelopeJson,
          sourceRegionsJson,
        },
        update: {
          envelopeJson,
          sourceRegionsJson,
          confirmedFieldsJson: Prisma.DbNull,
          confirmedBy: null,
          confirmedAt: null,
        },
        select: {
          envelopeJson: true,
          sourceRegionsJson: true,
          confirmedAt: true,
        },
      });
      await transaction.auditLog.create({
        data: {
          organisationId: actor.organisationId,
          actorUserId: actor.id,
          action: "DOCUMENT_EXTRACTION_CREATED",
          resourceType: "UploadedDocument",
          resourceId: document.id,
          metadata: {
            provider: extractionResult.usage.provider,
            modelId: extractionResult.usage.modelId,
            outcome: extractionResult.usage.outcome,
          },
        },
      });
      return saved;
    });

    return NextResponse.json({ extraction });
  } catch (error) {
    return apiError(error);
  }
}
