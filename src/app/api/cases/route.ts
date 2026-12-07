import { NextResponse } from "next/server";
import { z } from "zod";
import { apiError } from "@/lib/http/apiError";
import { requireActor, requireOperator } from "@/lib/auth/requireActor";
import { prisma } from "@/lib/db";
import { caseOrganizationScope } from "@/lib/cases/caseScope";
import { assertNoFullAadhaar } from "@/lib/security/aadhaarGuard";
import { assertSameOrigin } from "@/lib/security/sameOrigin";
import { readBodyLimited } from "@/lib/http/readBodyLimited";

const createCaseSchema = z.object({
  displayName: z.string().trim().min(1).max(300),
  village: z.string().trim().min(1).max(150),
  season: z.enum(["KHARIF", "RABI", "SUMMER"]),
  seasonYear: z.number().int().min(2016).max(2100),
  consent: z.literal(true),
});

export async function GET() {
  try {
    const actor = await requireActor();
    const cases = await prisma.case.findMany({
      where: caseOrganizationScope(actor.organisationId, actor.farmerId),
      include: {
        farmer: { select: { displayName: true, village: true } },
        _count: { select: { documents: true } },
      },
      orderBy: { createdAt: "desc" },
    });

    return NextResponse.json({ cases });
  } catch (error) {
    return apiError(error);
  }
}

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    const actor = await requireActor();
    requireOperator(actor);
    const bytes = await readBodyLimited(request, 16_384);
    let body: unknown;
    try {
      body = JSON.parse(new TextDecoder().decode(bytes)) as unknown;
    } catch {
      return NextResponse.json({ error: "The case details are invalid." }, { status: 400 });
    }
    const parsed = createCaseSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Enter the farmer, village, season, year, and consent." }, { status: 400 });
    }

    assertNoFullAadhaar(parsed.data);
    const result = await prisma.$transaction(async (transaction) => {
      const farmer = await transaction.farmer.create({
        data: {
          displayName: parsed.data.displayName,
          village: parsed.data.village,
          organisationId: actor.organisationId,
        },
      });
      const caseRecord = await transaction.case.create({
        data: {
          farmerId: farmer.id,
          season: parsed.data.season,
          seasonYear: parsed.data.seasonYear,
        },
        include: { farmer: { select: { displayName: true, village: true } } },
      });

      await transaction.consentRecord.create({
        data: {
          farmerId: farmer.id,
          userId: actor.id,
          purpose: "Crop-insurance document consistency check",
          consentedAt: new Date(),
        },
      });
      await transaction.auditLog.create({
        data: {
          organisationId: actor.organisationId,
          actorUserId: actor.id,
          action: "CASE_CREATED",
          resourceType: "Case",
          resourceId: caseRecord.id,
        },
      });

      return caseRecord;
    });

    return NextResponse.json({ case: result }, { status: 201 });
  } catch (error) {
    return apiError(error);
  }
}
