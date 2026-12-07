import Link from "next/link";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { AppHeader } from "@/components/AppHeader";
import { AuthenticationError, requireActor } from "@/lib/auth/requireActor";
import { prisma } from "@/lib/db";
import { caseOrganizationScope } from "@/lib/cases/caseScope";

export default async function HomePage() {
  let actor: Awaited<ReturnType<typeof requireActor>>;
  try {
    actor = await requireActor();
  } catch (error) {
    if (error instanceof AuthenticationError) redirect("/login");
    throw error;
  }

  const [t, cases] = await Promise.all([
    getTranslations("home"),
    prisma.case.findMany({
      where: caseOrganizationScope(actor.organisationId, actor.farmerId),
      include: {
        farmer: { select: { displayName: true, village: true } },
        _count: { select: { documents: true } },
      },
      orderBy: { createdAt: "desc" },
    }),
  ]);
  const seasonLabels = {
    KHARIF: "kharif",
    RABI: "rabi",
    SUMMER: "summer",
  } as const;
  const seasons = await getTranslations("caseForm");
  const documentCount = cases.reduce((total, caseRecord) => total + caseRecord._count.documents, 0);

  return (
    <main className="page">
      <AppHeader />
      <section className="dashboard-hero">
        <div>
          <span className="eyebrow">{t(actor.role === "farmer" ? "farmerWorkspace" : "workspace")}</span>
          <h1>{t("title")}</h1>
          <p>{t("subtitle")}</p>
        </div>
        {actor.role !== "farmer" && <Link className="button dashboard-hero-action" href="/cases/new"><span aria-hidden="true">+</span> {t("newCase")}</Link>}
      </section>
      <div className="dashboard-stats">
        <div className="stat-card"><span>{t("title")}</span><strong>{cases.length}</strong></div>
        <div className="stat-card"><span>{t("documents")}</span><strong>{documentCount}</strong></div>
      </div>
      <div className="dashboard-grid">
        <section className="card case-list" aria-labelledby="case-list-heading">
          <div className="case-list-heading">
            <h2 id="case-list-heading">{t("title")}</h2>
            <span className="case-count">{cases.length}</span>
          </div>
          {cases.length === 0 ? (
            <div className="empty-state"><p>{t(actor.role === "farmer" ? "farmerEmpty" : "empty")}</p>{actor.role !== "farmer" && <Link className="button button-secondary" href="/cases/new">{t("newCase")}</Link>}</div>
          ) : (
            cases.map((caseRecord) => (
              <div className="case-row dashboard-case" key={caseRecord.id}>
                <div>
                  <strong>{caseRecord.farmer.displayName}</strong>
                  <div className="muted">
                    {caseRecord.farmer.village} · {seasons(seasonLabels[caseRecord.season])} {caseRecord.seasonYear}
                  </div>
                </div>
                <div className="row">
                  <span className="document-count">
                    {caseRecord._count.documents} {t("documents")}
                  </span>
                  <Link href={`/cases/${encodeURIComponent(caseRecord.id)}`}>{t("openCase")} <span aria-hidden="true">→</span></Link>
                </div>
              </div>
            ))
          )}
        </section>
        <aside className="card workflow-card">
          {actor.role === "farmer" ? <p>{t("farmerReadOnly")}</p> : <>
          <h2>{t("workflowTitle")}</h2>
          <ol>
            <li>{t("stepConsent")}</li>
            <li>{t("stepReview")}</li>
            <li>{t("stepChecks")}</li>
          </ol>
          </>}
          <p>{t("disclaimer")}</p>
        </aside>
      </div>
    </main>
  );
}
