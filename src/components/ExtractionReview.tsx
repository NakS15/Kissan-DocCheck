"use client";

import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import { useTranslations } from "next-intl";
import { ExtractionEnvelope } from "@/lib/schemas/documents";
import type { DocumentType, DocumentExtraction } from "@/lib/schemas/documents";
import { createEmptyExtraction } from "@/lib/ai/extractionDefaults";
import { sourceRegionsSchema } from "@/lib/ai/sourceRegions";
import type { SourceRegion } from "@/lib/ai/types";

type ReviewField = {
  value: string | number | null;
  confidence: number;
  sourceText: string | null;
};

type FieldDefinition = {
  path: string;
  label: string;
  kind?: "number" | "season";
  inputMode?: "numeric";
  maxLength?: number;
};

export type ExtractionReviewDocument = {
  id: string;
  type: DocumentType;
  envelope: ExtractionEnvelope | null;
  sourceRegions: Record<string, SourceRegion>;
  confirmedFields: DocumentExtraction | null;
  confirmedAt: string | null;
};

const FIELD_DEFINITIONS: Record<DocumentType, FieldDefinition[]> = {
  AADHAAR_MASKED: [
    { path: "name", label: "name" },
    { path: "nameLocalScript", label: "nameLocalScript" },
    { path: "aadhaarLast4", label: "aadhaarLast4", inputMode: "numeric", maxLength: 4 },
  ],
  BANK_PASSBOOK: [
    { path: "accountHolderName", label: "accountHolderName" },
    { path: "accountNumberLast4", label: "accountNumberLast4", inputMode: "numeric", maxLength: 4 },
    { path: "ifsc", label: "ifsc" },
    { path: "bankName", label: "bankName" },
    { path: "branch", label: "branch" },
  ],
  LAND_RECORD_7_12: [
    { path: "surveyOrGatNumber", label: "surveyOrGatNumber" },
    { path: "village", label: "village" },
    { path: "taluka", label: "taluka" },
    { path: "district", label: "district" },
    { path: "areaRaw", label: "areaRaw" },
    { path: "extractDate", label: "extractDate" },
  ],
  PMFBY_POLICY_RECEIPT: [
    { path: "applicationOrPolicyNumber", label: "applicationOrPolicyNumber" },
    { path: "farmerName", label: "farmerName" },
    { path: "insuredCrop", label: "insuredCrop" },
    { path: "insuredAreaRaw", label: "insuredAreaRaw" },
    { path: "season", label: "season", kind: "season" },
    { path: "seasonYear", label: "seasonYear", kind: "number" },
    { path: "surveyOrGatNumber", label: "surveyOrGatNumber" },
    { path: "premiumPaidPaise", label: "premiumPaidPaise", kind: "number" },
  ],
  SOWING_DECLARATION: [
    { path: "farmerName", label: "farmerName" },
    { path: "crop", label: "crop" },
    { path: "sownAreaRaw", label: "sownAreaRaw" },
    { path: "surveyOrGatNumber", label: "surveyOrGatNumber" },
    { path: "declarationDate", label: "declarationDate" },
  ],
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isReviewField(value: unknown): value is ReviewField {
  return isRecord(value) &&
    (typeof value.value === "string" || typeof value.value === "number" || value.value === null) &&
    typeof value.confidence === "number" &&
    (typeof value.sourceText === "string" || value.sourceText === null);
}

function getPathValue(root: unknown, path: string): unknown {
  let value = root;
  for (const segment of path.split(".")) {
    if (Array.isArray(value)) {
      value = value[Number(segment)];
    } else if (isRecord(value)) {
      value = value[segment];
    } else {
      return undefined;
    }
  }
  return value;
}

function setFieldValue(
  root: DocumentExtraction,
  path: string,
  nextValue: string | number | null,
): DocumentExtraction {
  const copy = structuredClone(root);
  const parts = path.split(".");
  let current: unknown = copy;
  for (let index = 0; index < parts.length; index += 1) {
    const part = parts[index];
    if (part === undefined) return copy;
    if (Array.isArray(current)) {
      const arrayIndex = Number(part);
      if (!Number.isInteger(arrayIndex) || arrayIndex < 0) return copy;
      if (current[arrayIndex] === undefined) {
        current[arrayIndex] = { value: null, confidence: 0, sourceText: null };
      }
      current = current[arrayIndex];
    } else if (isRecord(current)) {
      if (!(part in current)) {
        current[part] = { value: null, confidence: 0, sourceText: null };
      }
      current = current[part];
    } else {
      return copy;
    }
  }
  if (isReviewField(current)) current.value = nextValue;
  return copy;
}

function addArrayEntry(root: DocumentExtraction, path: "holderNames" | "cropsListed"): DocumentExtraction {
  const copy = structuredClone(root);
  const values = getPathValue(copy, path);
  if (Array.isArray(values)) {
    values.push({ value: null, confidence: 0, sourceText: null });
  }
  return copy;
}

function fieldDefinitions(documentType: DocumentType, extraction: DocumentExtraction): FieldDefinition[] {
  const fields = [...FIELD_DEFINITIONS[documentType]];
  if (extraction.documentType === "LAND_RECORD_7_12") {
    const holderCount = Math.max(1, extraction.holderNames.length);
    const cropCount = extraction.cropsListed.length;
    for (let index = 0; index < holderCount; index += 1) {
      fields.unshift({ path: `holderNames.${index}`, label: "holderName", maxLength: 300 });
    }
    for (let index = 0; index < cropCount; index += 1) {
      fields.push({ path: `cropsListed.${index}`, label: "cropListed", maxLength: 300 });
    }
  }
  return fields;
}

function SourceCrop({
  documentId,
  imageUrl,
  imageFailed,
  fieldLabel,
  region,
}: {
  documentId: string;
  imageUrl: string | null;
  imageFailed: boolean;
  fieldLabel: string;
  region?: SourceRegion;
}) {
  const t = useTranslations("review");
  const [failed, setFailed] = useState(false);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    let active = true;
    if (!imageUrl) return;
    const image = new Image();
    image.onload = () => {
      if (!active) return;
      const canvas = canvasRef.current;
      if (!canvas) return;
      const rectangle = region ?? { x: 0, y: 0, width: 1, height: 1 };
      const sx = Math.round(rectangle.x * image.naturalWidth);
      const sy = Math.round(rectangle.y * image.naturalHeight);
      const sw = Math.max(1, Math.round(rectangle.width * image.naturalWidth));
      const sh = Math.max(1, Math.round(rectangle.height * image.naturalHeight));
      canvas.width = sw;
      canvas.height = sh;
      const context = canvas.getContext("2d");
      if (!context) {
        setFailed(true);
        return;
      }
      context.drawImage(image, sx, sy, sw, sh, 0, 0, sw, sh);
    };
    image.onerror = () => {
      if (active) setFailed(true);
    };
    image.src = imageUrl;
    return () => {
      active = false;
      image.onload = null;
      image.onerror = null;
    };
  }, [documentId, imageUrl, region]);

  return (
    <figure className="source-crop">
      {failed || imageFailed ? (
        <p className="muted">{t("sourceUnavailable")}</p>
      ) : !imageUrl ? (
        <p className="muted">{t("sourceLoading")}</p>
      ) : (
        <canvas ref={canvasRef} aria-label={t("sourceCrop", { field: fieldLabel })} />
      )}
      {!region && !failed && <figcaption className="muted">{t("wholePageShown")}</figcaption>}
    </figure>
  );
}

export function ExtractionReview({
  document,
  highlightedSources,
  disabled,
  extractionBusy,
  manualOnly = false,
  onExtractionStart,
  onExtractionEnd,
  onStatusChange,
}: {
  document: ExtractionReviewDocument;
  highlightedSources: string[];
  disabled: boolean;
  extractionBusy: boolean;
  manualOnly?: boolean;
  onExtractionStart: () => boolean;
  onExtractionEnd: () => void;
  onStatusChange: (documentId: string, confirmed: boolean) => void;
}) {
  const t = useTranslations("review");
  const upload = useTranslations("upload");
  const common = useTranslations("common");
  const [envelope, setEnvelope] = useState(document.envelope);
  const [regions, setRegions] = useState(document.sourceRegions);
  const [sourceImageUrl, setSourceImageUrl] = useState<string | null>(null);
  const [sourceImageFailed, setSourceImageFailed] = useState(false);
  const [extraction, setExtraction] = useState<DocumentExtraction | null>(
    document.confirmedFields ?? document.envelope?.extraction ?? null,
  );
  const [confirmed, setConfirmed] = useState(Boolean(document.confirmedAt));
  const [dirty, setDirty] = useState(false);
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState<"failed" | "invalid" | "providerUnavailable" | "confirmed" | null>(null);
  const hasExtraction = extraction !== null;

  useEffect(() => {
    if (!hasExtraction) return;
    let active = true;
    let objectUrl: string | null = null;
    fetch(`/api/documents/${encodeURIComponent(document.id)}`, { cache: "no-store" })
      .then((response) => {
        if (!response.ok) throw new Error("Protected source image could not be loaded.");
        return response.blob();
      })
      .then((blob) => {
        objectUrl = URL.createObjectURL(blob);
        if (active) setSourceImageUrl(objectUrl);
        else URL.revokeObjectURL(objectUrl);
      })
      .catch((error: unknown) => {
        console.error("Protected source image could not be loaded.", error);
        if (active) setSourceImageFailed(true);
      });
    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [document.id, hasExtraction]);

  function changeField(path: string, value: string | number | null) {
    if (!extraction) return;
    setExtraction(setFieldValue(extraction, path, value));
    setDirty(true);
    setConfirmed(false);
    onStatusChange(document.id, false);
    setMessage(null);
  }

  async function runExtraction() {
    if (!onExtractionStart()) return;
    setPending(true);
    setMessage(null);
    try {
      const response = await fetch(`/api/documents/${encodeURIComponent(document.id)}/extract`, {
        method: "POST",
      });
      if (!response.ok) {
        setMessage(response.status === 502 || response.status === 503 ? "providerUnavailable" : "failed");
        return;
      }
      const payload: unknown = await response.json();
      if (!isRecord(payload) || !isRecord(payload.extraction)) {
        setMessage("failed");
        return;
      }
      const nextEnvelope = ExtractionEnvelope.parse(payload.extraction.envelopeJson);
      const nextRegions = sourceRegionsSchema.parse(payload.extraction.sourceRegionsJson ?? {});
      setEnvelope(nextEnvelope);
      setRegions(nextRegions);
      setExtraction(nextEnvelope.extraction ?? createEmptyExtraction(document.type));
      setDirty(false);
      setConfirmed(false);
      onStatusChange(document.id, false);
    } catch {
      console.error("Document extraction request failed or returned invalid data.");
      setMessage("failed");
    } finally {
      setPending(false);
      onExtractionEnd();
    }
  }

  function startManualEntry() {
    setEnvelope({
      extraction: null,
      unreadableReason: null,
      modelId: "manual-entry",
      promptVersion: "manual-entry.v1",
      needsHumanReview: true,
    });
    setRegions({});
    setExtraction(createEmptyExtraction(document.type));
    setDirty(true);
    setConfirmed(false);
    onStatusChange(document.id, false);
    setMessage(null);
  }

  async function confirmFields(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!extraction) return;
    setPending(true);
    setMessage(null);
    try {
      const response = await fetch(`/api/documents/${encodeURIComponent(document.id)}/confirm`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ confirmedFields: extraction }),
      });
      if (!response.ok) {
        setMessage(response.status === 400 ? "invalid" : "failed");
        return;
      }
      setDirty(false);
      setConfirmed(true);
      onStatusChange(document.id, true);
      setMessage("confirmed");
    } catch {
      setMessage("failed");
    } finally {
      setPending(false);
    }
  }

  const descriptors = extraction ? fieldDefinitions(document.type, extraction) : [];
  const messageText = message ? t(message) : "";

  return (
    <section className="card extraction-review" data-testid="extraction-review" id={`review-${document.id}`}>
      <div className="section-heading">
        <h3>{upload(document.type === "AADHAAR_MASKED" ? "aadhaar"
          : document.type === "BANK_PASSBOOK" ? "bank"
            : document.type === "LAND_RECORD_7_12" ? "land"
              : document.type === "PMFBY_POLICY_RECEIPT" ? "policy" : "sowing")}</h3>
        {confirmed && !dirty && <span className="status-pill status-ok">{t("confirmed")}</span>}
      </div>
      {!extraction ? (
        <div className="review-actions">
          {!manualOnly && <button type="button" onClick={runExtraction} disabled={pending || disabled || extractionBusy}>
            {pending ? common("loading") : t("extract")}
          </button>}
          <button type="button" className="button-secondary" onClick={startManualEntry} disabled={pending || disabled}>
            {t("manualEntry")}
          </button>
        </div>
      ) : (
        <>
          {envelope?.unreadableReason && (
            <p className="status-pill status-warn">
              {t("unreadable", { reason: t(`reason.${envelope.unreadableReason}`) })}
            </p>
          )}
          {envelope?.needsHumanReview && !confirmed && <p className="muted">{t("reviewRequired")}</p>}
          <form className="review-fields" onSubmit={confirmFields}>
            {descriptors.map((descriptor) => {
              const field = getPathValue(extraction, descriptor.path);
              const value = isReviewField(field) ? field : { value: null, confidence: 0, sourceText: null };
              const fieldLabel = t(`fields.${descriptor.label}`);
              const sourceKey = descriptor.path;
              const highlighted = highlightedSources.includes(`${document.id}:${sourceKey}`);
              const lowConfidence = !confirmed && envelope?.modelId !== "manual-entry" &&
                (value.value === null || value.confidence < 0.75);
              return (
                <div
                  className={`review-field${lowConfidence ? " low-confidence" : ""}${highlighted ? " highlighted-field" : ""}`}
                  id={`${document.id}:${sourceKey}`}
                  key={sourceKey}
                >
                  <label className="field">
                    <span>{fieldLabel}</span>
                    {descriptor.kind === "season" ? (
                      <select
                        aria-label={fieldLabel}
                        value={typeof value.value === "string" ? value.value : ""}
                        disabled={pending || disabled}
                        onChange={(event) => changeField(descriptor.path, event.target.value || null)}
                      >
                        <option value="">{t("selectValue")}</option>
                        <option value="KHARIF">{t("seasons.kharif")}</option>
                        <option value="RABI">{t("seasons.rabi")}</option>
                        <option value="SUMMER">{t("seasons.summer")}</option>
                      </select>
                    ) : (
                      <input
                        aria-label={fieldLabel}
                        autoComplete="off"
                        inputMode={descriptor.inputMode}
                        maxLength={descriptor.maxLength ?? 300}
                        type={descriptor.kind === "number" ? "number" : "text"}
                        step={descriptor.kind === "number" ? "1" : undefined}
                        disabled={pending || disabled}
                        value={value.value === null ? "" : String(value.value)}
                        onChange={(event) => {
                          const raw = event.target.value;
                          const nextValue = descriptor.kind === "number"
                            ? (raw === "" ? null : Number.isSafeInteger(Number(raw)) ? Number(raw) : null)
                            : (raw || null);
                          changeField(descriptor.path, nextValue);
                        }}
                      />
                    )}
                  </label>
                  <div className="review-field-meta">
                    {envelope?.modelId !== "manual-entry" && (
                      <span className={lowConfidence ? "confidence-low" : "muted"}>
                        {t("confidence", { value: Math.round(value.confidence * 100) })}
                      </span>
                    )}
                    <SourceCrop
                      documentId={document.id}
                      imageUrl={sourceImageUrl}
                      imageFailed={sourceImageFailed}
                      fieldLabel={fieldLabel}
                      region={regions[descriptor.path]}
                    />
                  </div>
                </div>
              );
            })}
            {extraction.documentType === "LAND_RECORD_7_12" && (
              <div className="review-actions">
                <button
                  type="button"
                  className="button-secondary"
                  disabled={pending || disabled}
                  onClick={() => {
                    setExtraction(addArrayEntry(extraction, "holderNames"));
                    setDirty(true);
                    setConfirmed(false);
                    onStatusChange(document.id, false);
                  }}
                >
                  {t("addHolder")}
                </button>
                <button
                  type="button"
                  className="button-secondary"
                  disabled={pending || disabled}
                  onClick={() => {
                    setExtraction(addArrayEntry(extraction, "cropsListed"));
                    setDirty(true);
                    setConfirmed(false);
                    onStatusChange(document.id, false);
                  }}
                >
                  {t("addCrop")}
                </button>
              </div>
            )}
            {message && <p className={message === "confirmed" ? "success" : "error"} role="status">{messageText}</p>}
            <button type="submit" disabled={pending || disabled || (!dirty && confirmed)}>
              {pending ? common("loading") : t("confirmFields")}
            </button>
          </form>
        </>
      )}
      {!extraction && message && <p className="error" role="status">{messageText}</p>}
    </section>
  );
}
