import { createHash } from "node:crypto";
import { NextResponse } from "next/server";
import { DocumentType } from "@/lib/schemas/documents";
import { apiError } from "@/lib/http/apiError";
import { requireActor, requireOperator } from "@/lib/auth/requireActor";
import { prisma } from "@/lib/db";
import { assertNoFullAadhaar } from "@/lib/security/aadhaarGuard";
import { assertSameOrigin } from "@/lib/security/sameOrigin";
import { storeEncryptedFile, deleteEncryptedFile } from "@/lib/storage/encryptedLocalStorage";
import { readFormDataLimited } from "@/lib/http/readBodyLimited";

const MAX_FILE_BYTES = 10 * 1024 * 1024;
const DEFAULT_RETENTION_DAYS = 30;

function retentionDays(): number {
  const raw = process.env.FILE_RETENTION_DAYS;
  if (raw === undefined) return DEFAULT_RETENTION_DAYS;
  const days = Number(raw);
  if (!Number.isInteger(days) || days < 1 || days > 3650) {
    throw new Error("FILE_RETENTION_DAYS must be an integer between 1 and 3650.");
  }
  return days;
}

function isJpeg(data: Uint8Array): boolean {
  return data.length >= 4 &&
    data[0] === 0xff &&
    data[1] === 0xd8 &&
    data[data.length - 2] === 0xff &&
    data[data.length - 1] === 0xd9;
}

type RouteContext = { params: Promise<{ caseId: string }> };

export async function POST(request: Request, context: RouteContext) {
  let storageKey: string | undefined;
  try {
    assertSameOrigin(request);
    const actor = await requireActor();
    requireOperator(actor);
    const { caseId } = await context.params;
    const form = await readFormDataLimited(request, MAX_FILE_BYTES + 32_768);
    const typeValue = form.get("type");
    const fileValue = form.get("file");
    const parsedType = DocumentType.safeParse(typeValue);

    if (!parsedType.success || !(fileValue instanceof File)) {
      return NextResponse.json({ error: "Choose a document type and image." }, { status: 400 });
    }
    if (fileValue.type !== "image/jpeg" || fileValue.size > MAX_FILE_BYTES || fileValue.size === 0) {
      return NextResponse.json({ error: "Upload a masked JPEG image smaller than 10 MB." }, { status: 400 });
    }

    const caseRecord = await prisma.case.findFirst({
      where: {
        id: caseId,
        farmer: {
          is: {
            organisationId: actor.organisationId,
            consents: { some: { withdrawnAt: null } },
          },
        },
      },
      select: { id: true },
    });
    if (!caseRecord) {
      return NextResponse.json({ error: "Case not found or consent is not active." }, { status: 404 });
    }

    const bytes = new Uint8Array(await fileValue.arrayBuffer());
    if (!isJpeg(bytes)) {
      return NextResponse.json({ error: "The uploaded file is not a valid JPEG image." }, { status: 400 });
    }

    const fileHash = createHash("sha256").update(bytes).digest();
    assertNoFullAadhaar({ documentType: parsedType.data });
    const encryptedKey = await storeEncryptedFile(bytes);
    storageKey = encryptedKey;
    const uploadedAt = new Date();
    const purgeAfter = new Date(uploadedAt.getTime() + retentionDays() * 24 * 60 * 60 * 1000);

    const document = await prisma.$transaction(async (transaction) => {
      const created = await transaction.uploadedDocument.create({
        data: {
          caseId: caseRecord.id,
          type: parsedType.data,
          storageKey: encryptedKey,
          sha256: fileHash,
          uploadedAt,
          purgeAfter,
        },
        select: { id: true, type: true, uploadedAt: true, purgeAfter: true },
      });
      await transaction.auditLog.create({
        data: {
          organisationId: actor.organisationId,
          actorUserId: actor.id,
          action: "DOCUMENT_UPLOADED",
          resourceType: "UploadedDocument",
          resourceId: created.id,
          metadata: { type: created.type },
        },
      });
      return created;
    });

    return NextResponse.json({ document }, { status: 201 });
  } catch (error) {
    if (storageKey) {
      try {
        await deleteEncryptedFile(storageKey);
      } catch (cleanupError) {
        return apiError(new AggregateError([error, cleanupError], "Upload failed and encrypted-file cleanup failed."));
      }
    }
    return apiError(error);
  }
}
