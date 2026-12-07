"use client";

import { useCallback, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { CheckResult as CheckResultSchema } from "@/lib/schemas/documents";
import type { CheckResult } from "@/lib/schemas/documents";
import type { ExtractionReviewDocument } from "@/components/ExtractionReview";
import { ExtractionReview } from "@/components/ExtractionReview";
import { LossReportTimer } from "@/components/LossReportTimer";

type InitialCheckRun = {
  results: CheckResult[];
  configVersion: string;
} | null;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

export function CaseAnalysis({
  caseId,
  documents,
  initialCheckRun,
  initialOccurredAt,
  verifiedOn,
  sourceUrls,
  readOnly = false,
  manualOnly = false,
}: {
  caseId: string;
  documents: ExtractionReviewDocument[];
  initialCheckRun: InitialCheckRun;
  initialOccurredAt: string | null;
  verifiedOn: string;
  sourceUrls: string[];
  readOnly?: boolean;
  manualOnly?: boolean;
}) {
  const t = useTranslations("checks");
  const common = useTranslations("common");
  const [confirmed, setConfirmed] = useState<Record<string, boolean>>(
    Object.fromEntries(documents.map((document) => [document.id, Boolean(document.confirmedAt)])),
  );
  const [highlightedSources, setHighlightedSources] = useState<string[]>([]);
  const [results, setResults] = useState<CheckResult[] | null>(initialCheckRun?.results ?? null);
  const [configVersion, setConfigVersion] = useState(initialCheckRun?.configVersion ?? "");
  const [calibrationOptIn, setCalibrationOptIn] = useState(false);
  const [pending, setPending] = useState(false);
  const [extracting, setExtracting] = useState(false);
  const [error, setError] = useState<"missingConfirmations" | "failed" | null>(null);
  const resultsGeneration = useRef(0);
  const extractionInProgress = useRef(false);

  const invalidateResults = useCallback(() => {
    resultsGeneration.current += 1;
    setResults(null);
    setConfigVersion("");
  }, []);

  const allConfirmed = documents.length > 0 && documents.every((document) => confirmed[document.id] === true);

  async function runChecks() {
    if (!allConfirmed) {
      setError("missingConfirmations");
      return;
    }
    setPending(true);
    setError(null);
    const generation = resultsGeneration.current;
    try {
      const response = await fetch(`/api/cases/${encodeURIComponent(caseId)}/checks`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ calibrationOptIn }),
      });
      if (!response.ok) {
        setError(response.status === 409 ? "missingConfirmations" : "failed");
        return;
      }
      const body: unknown = await response.json();
      if (generation !== resultsGeneration.current) return;
      if (!isRecord(body) || !isRecord(body.checkRun)) {
        setError("failed");
        return;
      }
      const parsed = CheckResultSchema.array().safeParse(body.checkRun.results);
      if (!parsed.success || typeof body.checkRun.configVersion !== "string") {
        setError("failed");
        return;
      }
      setResults(parsed.data);
      setConfigVersion(body.checkRun.configVersion);
    } catch {
      setError("failed");
    } finally {
      setPending(false);
    }
  }

  function showSource(sources: string[]) {
    const validSources = sources.filter((source) => documents.some((document) => source.startsWith(`${document.id}:`)));
    setHighlightedSources(validSources);
    const first = validSources[0];
    if (first) {
      window.setTimeout(() => document.getElementById(first)?.scrollIntoView({ behavior: "smooth", block: "center" }), 0);
    }
  }

  const nonOkResults = results?.filter((item) => item.severity !== "OK") ?? [];
  const shareContent = results
    ? [
        t("shareTitle"),
        ...nonOkResults.map((item) =>
          `${t(`severity.${item.severity}`)}: ${t(item.messageKey, item.params)} - ${item.hints.length
            ? item.hints.map((hint) => t(`fix.${hint}`, item.params)).join("; ")
            : t("noFixNeeded")}`),
        t("verifiedOn", { date: verifiedOn }),
        t("disclaimer"),
      ].join("\n")
    : "";
  const shareUrl = `https://wa.me/?text=${encodeURIComponent(shareContent)}`;

  return (
    <section className="case-analysis">
      {!readOnly && <section className="card">
        <h2>{t("reviewTitle")}</h2>
        <p className="muted">{t("reviewInstructions")}</p>
        <p className="translation-note">{t("draftTranslationNotice")}</p>
        {extracting && <p className="muted" role="status">{t("extractOneAtATime")}</p>}
        {documents.map((document) => (
          <ExtractionReview
            key={document.id}
            document={document}
            highlightedSources={highlightedSources}
            disabled={pending}
            extractionBusy={extracting}
            manualOnly={manualOnly}
            onExtractionStart={() => {
              if (extractionInProgress.current) return false;
              extractionInProgress.current = true;
              setExtracting(true);
              return true;
            }}
            onExtractionEnd={() => {
              extractionInProgress.current = false;
              setExtracting(false);
            }}
            onStatusChange={(documentId, isConfirmed) => {
              setConfirmed((current) => ({ ...current, [documentId]: isConfirmed }));
              if (!isConfirmed) {
                invalidateResults();
              }
            }}
          />
        ))}
        <label className="consent calibration-consent">
          <input
            type="checkbox"
            checked={calibrationOptIn}
            onChange={(event) => setCalibrationOptIn(event.target.checked)}
          />
          <span>{t("calibrationOptIn")}</span>
        </label>
        {!allConfirmed && <p className="muted">{t("confirmBeforeChecks")}</p>}
        {error && <p className="error" role="alert">{t(error)}</p>}
        <button type="button" onClick={runChecks} disabled={!allConfirmed || pending}>
          {pending ? common("loading") : t("runChecks")}
        </button>
      </section>}

      {!readOnly && <LossReportTimer caseId={caseId} initialOccurredAt={initialOccurredAt} onChanged={invalidateResults} />}
      {readOnly && !results && <p className="card">{t("awaitingOperator")}</p>}

      {results && (
        <section className="card check-results" data-testid="check-results">
          <div className="section-heading">
            <div>
              <h2>{t("resultsTitle")}</h2>
              <p className="muted">{t("configVersion", { version: configVersion })}</p>
            </div>
            <div className="result-actions no-print">
              <button type="button" className="button-secondary" onClick={() => window.print()}>
                {t("printPdf")}
              </button>
              <a className="button button-secondary" href={shareUrl} target="_blank" rel="noreferrer">
                {t("shareWhatsApp")}
              </a>
            </div>
          </div>

          <div className="results-list">
            {results.map((item, index) => (
              <article
                className={`result-card severity-${item.severity.toLowerCase()}`}
                key={`${item.checkId}-${index}`}
              >
                <div className="result-heading">
                  <span className={`severity-pill severity-${item.severity.toLowerCase()}`}>
                    {t(`severity.${item.severity}`)}
                  </span>
                  <h3>{t(item.messageKey, item.params)}</h3>
                </div>
                {item.hints.length > 0 && (
                  <ul className="fix-list">
                    {item.hints.map((hint) => <li key={hint}>{t(`fix.${hint}`, item.params)}</li>)}
                  </ul>
                )}
                {!readOnly && item.sources.some((source) => documents.some((doc) => source.startsWith(`${doc.id}:`))) && (
                  <button
                    type="button"
                    className="button-link no-print"
                    onClick={() => showSource(item.sources)}
                  >
                    {t("showSource")}
                  </button>
                )}
              </article>
            ))}
          </div>

          {nonOkResults.length === 0 && <p className="status-pill status-ok">{t("noProblems")}</p>}
          <p className="muted">{t("disclaimer")}</p>
          <p className="muted">{t("verifiedOn", { date: verifiedOn })}</p>
          <div className="muted">
            <span>{t("officialSources")}</span>
            <ul>{sourceUrls.map((url) => (
              <li key={url}><a href={url} target="_blank" rel="noreferrer">{new URL(url).hostname}</a></li>
            ))}</ul>
          </div>

          <div className="printable-result" aria-hidden="true">
            <h1>{t("printTitle")}</h1>
            <p>{t("printIntro")}</p>
            {nonOkResults.length > 0 ? (
              <ol>
                {nonOkResults.map((item, index) => (
                  <li key={`${item.checkId}-${index}`}>
                    <strong>{t(item.messageKey, item.params)}</strong>
                    <ul>{item.hints.map((hint) => <li key={hint}>{t(`fix.${hint}`, item.params)}</li>)}</ul>
                  </li>
                ))}
              </ol>
            ) : <p>{t("noProblems")}</p>}
            <p>{t("verifiedOn", { date: verifiedOn })}</p>
            <p>{t("disclaimer")}</p>
            <p>{t("reportingHelp", { helpline: "14447" })}</p>
          </div>
        </section>
      )}
    </section>
  );
}
