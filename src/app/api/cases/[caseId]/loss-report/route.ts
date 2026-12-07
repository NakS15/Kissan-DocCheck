import { NextResponse } from "next/server";
import { z } from "zod";
import { apiError } from "@/lib/http/apiError";
import { readBodyLimited } from "@/lib/http/readBodyLimited";
import { requireActor, requireOperator } from "@/lib/auth/requireActor";
import { prisma } from "@/lib/db";
import { findCaseForOrganization } from "@/lib/cases/caseScope";
import { assertSameOrigin } from "@/lib/security/sameOrigin";
import { PMFBY_MAHARASHTRA_CONFIG } from "@/lib/checks/config/pmfby-maharashtra-2026-12-06";

type RouteContext = { params: Promise<{ caseId: string }> };

const requestSchema = z.object({ occurredAt: z.iso.datetime({ offset: true }).nullable() }).strict();

function timerPayload(occurredAt: Date | null, serverNow: Date) {
  const deadlineAt = occurredAt
    ? new Date(occurredAt.getTime() + PMFBY_MAHARASHTRA_CONFIG.reportingWindowHours * 3_600_000)
    : null;
  return {
    occurredAt,
    serverNow,
    deadlineAt,
    remainingMs: deadlineAt ? Math.max(0, deadlineAt.getTime() - serverNow.getTime()) : null,
    hours: PMFBY_MAHARASHTRA_CONFIG.reportingWindowHours,
    helpline: PMFBY_MAHARASHTRA_CONFIG.reportingHelpline,
  };
}

export async function GET(_request: Request, context: RouteContext) {
  try {
    const actor = await requireActor();
    const { caseId } = await context.params;
    const caseRecord = await findCaseForOrganization(
      ({ where }) => prisma.case.findFirst({
        where: { ...where, farmer: { is: { organisationId: actor.organisationId, consents: { some: { withdrawnAt: null } } } } },
        select: { id: true, lossOccurredAt: true },
      }),
      caseId,
      actor.organisationId,
      actor.farmerId,
    );
    if (!caseRecord) return NextResponse.json({ error: "Case not found or consent is not active." }, { status: 404 });
    return NextResponse.json(timerPayload(caseRecord.lossOccurredAt, new Date()));
  } catch (error) {
    return apiError(error);
  }
}

export async function POST(request: Request, context: RouteContext) {
  try {
    assertSameOrigin(request);
    const actor = await requireActor();
    requireOperator(actor);
    const { caseId } = await context.params;
    const bodyBytes = await readBodyLimited(request, 4_096);
    let body: unknown;
    try {
      body = JSON.parse(new TextDecoder().decode(bodyBytes)) as unknown;
    } catch {
      return NextResponse.json({ error: "Enter a valid loss event date and time." }, { status: 400 });
    }
    const parsedBody = requestSchema.safeParse(body);
    if (!parsedBody.success) {
      return NextResponse.json({ error: "Enter a valid loss event date and time." }, { status: 400 });
    }
    const occurredAt = parsedBody.data.occurredAt === null ? null : new Date(parsedBody.data.occurredAt);
    if (occurredAt && (!Number.isFinite(occurredAt.getTime()) || occurredAt.getTime() > Date.now())) {
      return NextResponse.json({ error: "Enter a valid loss event date and time that is not in the future." }, { status: 400 });
    }
    const caseRecord = await findCaseForOrganization(
      ({ where }) => prisma.case.findFirst({
        where: { ...where, farmer: { is: { organisationId: actor.organisationId, consents: { some: { withdrawnAt: null } } } } },
        select: { id: true, lossOccurredAt: true },
      }),
      caseId,
      actor.organisationId,
    );
    if (!caseRecord) return NextResponse.json({ error: "Case not found or consent is not active." }, { status: 404 });

    const saved = await prisma.$transaction(async (transaction) => {
      const updated = await transaction.case.updateMany({
        where: {
          id: caseRecord.id,
          lossOccurredAt: caseRecord.lossOccurredAt,
          farmer: { is: { organisationId: actor.organisationId, consents: { some: { withdrawnAt: null } } } },
        },
        data: { lossOccurredAt: occurredAt },
      });
      if (updated.count !== 1) return false;
      await transaction.auditLog.create({
        data: {
          organisationId: actor.organisationId,
          actorUserId: actor.id,
          action: "LOSS_OCCURRENCE_TIME_SET",
          resourceType: "Case",
          resourceId: caseRecord.id,
          metadata: {
            previousOccurredAt: caseRecord.lossOccurredAt?.toISOString() ?? null,
            occurredAt: occurredAt?.toISOString() ?? null,
          },
        },
      });
      return true;
    });
    if (!saved) return NextResponse.json({ error: "The case changed or consent is no longer active. Refresh and try again." }, { status: 409 });
    return NextResponse.json(timerPayload(occurredAt, new Date()));
  } catch (error) {
    return apiError(error);
  }
}
