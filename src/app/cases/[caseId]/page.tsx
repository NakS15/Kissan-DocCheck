import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { getLocale, getTranslations } from "next-intl/server";
import { AppHeader } from "@/components/AppHeader";
import { CaseAnalysis } from "@/components/CaseAnalysis";
import { DeleteFarmerButton } from "@/components/DeleteFarmerButton";
import { DocumentUpload } from "@/components/DocumentUpload";
import { AuthenticationError, requireActor } from "@/lib/auth/requireActor";
import { prisma } from "@/lib/db";
import { findCaseForOrganization } from "@/lib/cases/caseScope";
import { PMFBY_MAHARASHTRA_CONFIG } from "@/lib/checks/config/pmfby-maharashtra-2026-12-06";
import { sourceRegionsSchema } from "@/lib/ai/sourceRegions";
import {
  CheckResult,
  DocumentExtraction,
  ExtractionEnvelope,
} from "@/lib/schemas/documents";

/* eslint-disable @next/next/no-img-element -- Private images are served by a session-protected route. */

const typeLabels = {
  AADHAAR_MASKED: "aadhaar",
  BANK_PASSBOOK: "bank",
  LAND_RECORD_7_12: "land",
  PMFBY_POLICY_RECEIPT: "policy",
  SOWING_DECLARATION: "sowing",
} as const;
const seasonLabels = { KHARIF: "kharif", RABI: "rabi", SUMMER: "summer" } as const;

export default async function CasePage({ params }: { params: Promise<{ caseId: string }> }) {
  let actor: Awaited<ReturnType<typeof requireActor>>;
  try {
    actor = await requireActor();
  } catch (error) {
    if (error instanceof AuthenticationError) redirect("/login");
    throw error;
  }

  const { caseId } = await params;
  const caseRecord = await findCaseForOrganization(
    ({ where }) =>
      prisma.case.findFirst({
        include: {
          farmer: { select: { id: true, displayName: true, village: true } },
          documents: {
            select: {
              id: true,
              type: true,
              uploadedAt: true,
              extraction: {
                select: {
                  envelopeJson: true,
                  sourceRegionsJson: true,
                  confirmedFieldsJson: true,
                  confirmedAt: true,
                },
              },
            },
            orderBy: { uploadedAt: "desc" },
          },
          checkRuns: {
            orderBy: { createdAt: "desc" },
            take: 1,
            select: { results: true, configVersion: true, lossOccurredAtSnapshot: true, createdAt: true },
          },
        },
        where: {
          ...where,
          farmer: {
            is: {
              organisationId: actor.organisationId,
              consents: { some: { withdrawnAt: null } },
            },
          },
        },
      }),
    caseId,
    actor.organisationId,
    actor.farmerId,
  );
  if (!caseRecord) notFound();

  const latestCheckRun = caseRecord.checkRuns[0];
  const latestCheckRunIsCurrent = Boolean(
    latestCheckRun &&
    latestCheckRun.configVersion === PMFBY_MAHARASHTRA_CONFIG.version &&
    latestCheckRun.createdAt > caseRecord.updatedAt &&
    (caseRecord.lossOccurredAt?.getTime() ?? null) === (latestCheckRun.lossOccurredAtSnapshot?.getTime() ?? null) &&
    caseRecord.documents.length > 0 &&
    caseRecord.documents.every(
      (document) => document.extraction?.confirmedAt &&
        document.extraction.confirmedAt <= latestCheckRun.createdAt,
    ),
  );
  const initialCheckRun = latestCheckRunIsCurrent && latestCheckRun
    ? {
        results: zCheckResults(latestCheckRun.results),
        configVersion: latestCheckRun.configVersion,
      }
    : null;
  const reviewDocuments = caseRecord.documents.map((document) => {
    const extraction = document.extraction;
    const confirmedFields = extraction?.confirmedFieldsJson == null
      ? null
      : DocumentExtraction.parse(extraction.confirmedFieldsJson);
    if (confirmedFields && confirmedFields.documentType !== document.type) {
      throw new Error(`Confirmed extraction for document ${document.id} does not match its stored type.`);
    }
    return {
      id: document.id,
      type: document.type,
      envelope: extraction ? ExtractionEnvelope.parse(extraction.envelopeJson) : null,
      sourceRegions: sourceRegionsSchema.parse(extraction?.sourceRegionsJson ?? {}),
      confirmedFields,
      confirmedAt: extraction?.confirmedAt?.toISOString() ?? null,
    };
  });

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

  const [t, upload, locale] = await Promise.all([
    getTranslations("caseDetail"),
    getTranslations("upload"),
    getLocale(),
  ]);
  const season = await getTranslations("caseForm");

  return (
    <main className="page">
      <AppHeader />
      <p><Link href="/">{t("back")}</Link></p>
      <section className="card">
        <div className="section-heading">
          <div>
            <h1>{caseRecord.farmer.displayName}</h1>
            <p className="muted">
              {t("village")}: {caseRecord.farmer.village} · {t("season")}: {season(seasonLabels[caseRecord.season])} {caseRecord.seasonYear}
            </p>
          </div>
          {actor.role === "admin" && <DeleteFarmerButton farmerId={caseRecord.farmer.id} />}
        </div>
      </section>
      {actor.role !== "farmer" && <DocumentUpload caseId={caseRecord.id} />}
      <CaseAnalysis
        caseId={caseRecord.id}
        documents={reviewDocuments}
        initialCheckRun={initialCheckRun}
        initialOccurredAt={caseRecord.lossOccurredAt?.toISOString() ?? null}
        verifiedOn={PMFBY_MAHARASHTRA_CONFIG.verifiedOn}
        sourceUrls={[...PMFBY_MAHARASHTRA_CONFIG.sourceUrls]}
        readOnly={actor.role === "farmer"}
        manualOnly={process.env.DOCHECK_AI_PROVIDER === "manual"}
      />
      <section className="card">
        <h2>{t("documents")}</h2>
        {caseRecord.documents.length === 0 ? (
          <p className="muted">{t("empty")}</p>
        ) : (
          caseRecord.documents.map((document) => (
            <div className="case-row" key={document.id}>
              <div>
                <strong>{upload(typeLabels[document.type])}</strong>
                <div className="muted">
                  {new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short" }).format(document.uploadedAt)}
                </div>
              </div>
              <img
                className="thumbnail"
                src={`/api/documents/${encodeURIComponent(document.id)}`}
                alt={upload(typeLabels[document.type])}
                loading="lazy"
              />
            </div>
          ))
        )}
      </section>
      <p className="muted">{t("disclaimer")}</p>
    </main>
  );
}

function zCheckResults(value: unknown) {
  return CheckResult.array().parse(value);
}
