import { compareAll, compareNames } from "../match/nameMatch.ts";
import {
  CheckResult as CheckResultSchema,
  type CheckResult,
  type DocumentExtraction,
  type DocumentType,
} from "../schemas/documents.ts";
import type { SchemeConfig } from "./config/pmfby-maharashtra-2026-12-06.ts";
import { normalizeCropName } from "./crops.ts";
import { parseAreaSquareMetres } from "./area.ts";
import { normalizeSurveyNumber } from "./survey.ts";

export type ConfirmedDocument = {
  documentId: string;
  type: DocumentType;
  extraction: DocumentExtraction;
};

type NamedValue = {
  source: string;
  value: string;
  documentId: string;
  fieldPath: string;
};

type RunOptions = {
  serverNow: Date;
  lossOccurredAt: Date | null;
};

const severityRank = { OK: 0, WARN: 1, HIGH: 2, CRITICAL: 3 } as const;

function maximumSeverity(values: CheckResult["severity"][]): CheckResult["severity"] {
  return values.reduce((current, value) =>
    severityRank[value] > severityRank[current] ? value : current, "OK");
}

function result(
  checkId: CheckResult["checkId"],
  severity: CheckResult["severity"],
  messageKey: string,
  sources: string[] = [],
  hints: string[] = [],
  params: CheckResult["params"] = {},
): CheckResult {
  return CheckResultSchema.parse({ checkId, severity, messageKey, sources, hints, params });
}

function asName(value: string | null, document: ConfirmedDocument, fieldPath: string): NamedValue | null {
  if (!value?.trim()) return null;
  return {
    source: `${document.documentId}:${fieldPath}`,
    value: value.trim(),
    documentId: document.documentId,
    fieldPath,
  };
}

function namedFields(documents: ConfirmedDocument[]): {
  otherNames: NamedValue[];
  landHolders: NamedValue[];
} {
  const otherNames: NamedValue[] = [];
  const landHolders: NamedValue[] = [];

  for (const document of documents) {
    const extraction = document.extraction;
    if (extraction.documentType === "AADHAAR_MASKED") {
      const name = asName(extraction.name.value, document, "name");
      if (name) otherNames.push(name);
    } else if (extraction.documentType === "BANK_PASSBOOK") {
      const name = asName(extraction.accountHolderName.value, document, "accountHolderName");
      if (name) otherNames.push(name);
    } else if (extraction.documentType === "LAND_RECORD_7_12") {
      extraction.holderNames.forEach((holder, index) => {
        const name = asName(holder.value, document, `holderNames.${index}`);
        if (name) landHolders.push(name);
      });
    } else if (extraction.documentType === "PMFBY_POLICY_RECEIPT") {
      const name = asName(extraction.farmerName.value, document, "farmerName");
      if (name) otherNames.push(name);
    } else {
      const name = asName(extraction.farmerName.value, document, "farmerName");
      if (name) otherNames.push(name);
    }
  }

  return { otherNames, landHolders };
}

export function checkNamesAcrossDocuments(
  documents: ConfirmedDocument[],
  config: SchemeConfig,
): CheckResult {
  const { otherNames, landHolders } = namedFields(documents);
  if (otherNames.length + landHolders.length < 2) {
    return result("NAME_ACROSS_DOCUMENTS", "WARN", "result.name.insufficient", [], ["add_documents"]);
  }

  const comparisons = otherNames.length > 1
    ? compareAll(otherNames.map(({ source, value }) => ({ source, value })), config.nameMatch)
    : { results: [], worst: null };
  const severities: CheckResult["severity"][] = [];
  const sources: string[] = [];
  const hints = new Set<string>();

  if (comparisons.worst) {
    severities.push(comparisons.worst.result.severity);
    sources.push(comparisons.worst.a, comparisons.worst.b);
    comparisons.worst.result.hints.forEach((hint) => hints.add(hint));
  }

  if (landHolders.length > 0) {
    if (otherNames.length === 0) {
      return result("NAME_ACROSS_DOCUMENTS", "WARN", "result.name.insufficient", [], ["add_documents"]);
    }

    for (const name of otherNames) {
      const matches = landHolders.map((holder) => ({
        holder,
        comparison: compareNames(name.value, holder.value, config.nameMatch),
      }));
      const bestMatch = matches.reduce((best, candidate) =>
        !best ||
        candidate.comparison.score > best.comparison.score ||
        (candidate.comparison.score === best.comparison.score &&
          severityRank[candidate.comparison.severity] < severityRank[best.comparison.severity])
          ? candidate
          : best, undefined as (typeof matches)[number] | undefined);

      if (!bestMatch) continue;
      severities.push(bestMatch.comparison.severity);
      sources.push(
        `${name.documentId}:${name.fieldPath}`,
        `${bestMatch.holder.documentId}:${bestMatch.holder.fieldPath}`,
      );
      bestMatch.comparison.hints.forEach((hint) => hints.add(hint));
      if (bestMatch.comparison.severity === "HIGH" || bestMatch.comparison.severity === "CRITICAL") {
        hints.add("possible_mutation_or_tenancy_proof");
      }
    }
  }

  if (severities.length === 0) {
    return result("NAME_ACROSS_DOCUMENTS", "WARN", "result.name.insufficient", [], ["add_documents"]);
  }

  const severity = maximumSeverity(severities);
  return result(
    "NAME_ACROSS_DOCUMENTS",
    severity,
    severity === "OK" ? "result.name.match" : "result.name.review",
    [...new Set(sources)],
    [...hints],
  );
}

function checkIfscAndBankDetails(documents: ConfirmedDocument[]): CheckResult {
  const banks = documents.filter(
    (document): document is ConfirmedDocument & { extraction: Extract<DocumentExtraction, { documentType: "BANK_PASSBOOK" }> } =>
      document.extraction.documentType === "BANK_PASSBOOK",
  );
  if (banks.length === 0) {
    return result("IFSC_FORMAT", "WARN", "result.bank.missing", [], ["upload_bank_passbook"]);
  }

  const failed = banks.filter(({ extraction }) =>
    !extraction.ifsc.value ||
    !/^[A-Z]{4}0[A-Z0-9]{6}$/.test(extraction.ifsc.value) ||
    !extraction.bankName.value?.trim() ||
    !extraction.branch.value?.trim(),
  );
  if (failed.length === 0) {
    return result(
      "IFSC_FORMAT",
      "OK",
      "result.bank.complete",
      banks.flatMap(({ documentId }) => [
        `${documentId}:ifsc`,
        `${documentId}:bankName`,
        `${documentId}:branch`,
      ]),
    );
  }

  const hasInvalidIfsc = failed.some(({ extraction }) =>
    Boolean(extraction.ifsc.value) && !/^[A-Z]{4}0[A-Z0-9]{6}$/.test(extraction.ifsc.value ?? ""),
  );
  return result(
    "IFSC_FORMAT",
    hasInvalidIfsc ? "HIGH" : "WARN",
    hasInvalidIfsc ? "result.bank.ifscInvalid" : "result.bank.detailsMissing",
    failed.flatMap(({ documentId }) => [
      `${documentId}:ifsc`,
      `${documentId}:bankName`,
      `${documentId}:branch`,
    ]),
    ["check_with_bank_branch"],
  );
}

type SurveyValue = {
  documentId: string;
  fieldPath: string;
  value: string;
};

function surveyValues(documents: ConfirmedDocument[]): SurveyValue[] {
  const values: SurveyValue[] = [];
  for (const document of documents) {
    const extraction = document.extraction;
    let field: { value: string | null };
    if (extraction.documentType === "LAND_RECORD_7_12") {
      field = extraction.surveyOrGatNumber;
    } else if (extraction.documentType === "PMFBY_POLICY_RECEIPT") {
      field = extraction.surveyOrGatNumber;
    } else if (extraction.documentType === "SOWING_DECLARATION") {
      field = extraction.surveyOrGatNumber;
    } else {
      continue;
    }
    const normalized = normalizeSurveyNumber(field.value);
    if (normalized) {
      values.push({
        documentId: document.documentId,
        fieldPath: "surveyOrGatNumber",
        value: normalized,
      });
    }
  }
  return values;
}

function checkSurveyNumbers(documents: ConfirmedDocument[]): CheckResult {
  const values = surveyValues(documents);
  if (values.length < 2) {
    return result("SURVEY_NUMBER_MATCH", "WARN", "result.survey.insufficient", [], ["confirm_survey_numbers"]);
  }
  const distinct = new Set(values.map(({ value }) => value));
  if (distinct.size === 1) {
    return result(
      "SURVEY_NUMBER_MATCH",
      "OK",
      "result.survey.match",
      values.map(({ documentId, fieldPath }) => `${documentId}:${fieldPath}`),
    );
  }
  return result(
    "SURVEY_NUMBER_MATCH",
    "HIGH",
    "result.survey.mismatch",
    values.map(({ documentId, fieldPath }) => `${documentId}:${fieldPath}`),
    ["check_survey_at_source"],
  );
}

function checkInsuredArea(documents: ConfirmedDocument[]): CheckResult {
  const policy = documents.find(
    (document) => document.extraction.documentType === "PMFBY_POLICY_RECEIPT",
  );
  const land = documents.find(
    (document) => document.extraction.documentType === "LAND_RECORD_7_12",
  );
  if (!policy || policy.extraction.documentType !== "PMFBY_POLICY_RECEIPT" ||
      !land || land.extraction.documentType !== "LAND_RECORD_7_12") {
    return result("INSURED_AREA_VS_LAND_AREA", "WARN", "result.area.insufficient", [], ["upload_land_and_policy"]);
  }

  const insuredArea = parseAreaSquareMetres(policy.extraction.insuredAreaRaw.value);
  const landArea = parseAreaSquareMetres(land.extraction.areaRaw.value);
  const sources = [
    `${policy.documentId}:insuredAreaRaw`,
    `${land.documentId}:areaRaw`,
  ];
  if (insuredArea === null || landArea === null) {
    return result(
      "INSURED_AREA_VS_LAND_AREA",
      "WARN",
      "result.area.unreadable",
      sources,
      ["confirm_area_units"],
    );
  }
  if (insuredArea > landArea) {
    return result(
      "INSURED_AREA_VS_LAND_AREA",
      "HIGH",
      "result.area.insuredExceedsLand",
      sources,
      ["check_area_at_source"],
      { insuredArea, landArea },
    );
  }
  return result(
    "INSURED_AREA_VS_LAND_AREA",
    "OK",
    "result.area.withinLand",
    sources,
    [],
    { insuredArea, landArea },
  );
}

function checkCropNames(documents: ConfirmedDocument[]): CheckResult {
  const policy = documents.find(
    (document) => document.extraction.documentType === "PMFBY_POLICY_RECEIPT",
  );
  const sowing = documents.find(
    (document) => document.extraction.documentType === "SOWING_DECLARATION",
  );
  if (!policy || policy.extraction.documentType !== "PMFBY_POLICY_RECEIPT" ||
      !sowing || sowing.extraction.documentType !== "SOWING_DECLARATION") {
    return result("INSURED_CROP_VS_SOWN_CROP", "WARN", "result.crop.insufficient", [], ["upload_policy_and_sowing"]);
  }
  const insuredCrop = normalizeCropName(policy.extraction.insuredCrop.value);
  const sownCrop = normalizeCropName(sowing.extraction.crop.value);
  const sources = [
    `${policy.documentId}:insuredCrop`,
    `${sowing.documentId}:crop`,
  ];
  if (!insuredCrop || !sownCrop) {
    return result(
      "INSURED_CROP_VS_SOWN_CROP",
      "WARN",
      "result.crop.unreadable",
      sources,
      ["confirm_crop_names"],
    );
  }
  if (insuredCrop !== sownCrop) {
    return result(
      "INSURED_CROP_VS_SOWN_CROP",
      "HIGH",
      "result.crop.mismatch",
      sources,
      ["check_crop_with_csc"],
    );
  }
  return result("INSURED_CROP_VS_SOWN_CROP", "OK", "result.crop.match", sources);
}

function checkLandRecordAge(
  documents: ConfirmedDocument[],
  config: SchemeConfig,
  serverNow: Date,
): CheckResult {
  const records = documents.filter(
    (document): document is ConfirmedDocument & { extraction: Extract<DocumentExtraction, { documentType: "LAND_RECORD_7_12" }> } =>
      document.extraction.documentType === "LAND_RECORD_7_12",
  );
  if (records.length === 0) {
    return result("LAND_RECORD_AGE", "WARN", "result.land.missing", [], ["upload_land_record"]);
  }

  const ages = records.flatMap(({ documentId, extraction }) => {
    const rawDate = extraction.extractDate.value;
    if (!rawDate) return [];
    const extractDate = new Date(`${rawDate}T00:00:00.000Z`);
    if (Number.isNaN(extractDate.getTime())) return [];
    return [{
      documentId,
      extractDate,
      ageDays: Math.floor((serverNow.getTime() - extractDate.getTime()) / 86_400_000),
    }];
  });
  if (ages.length === 0) {
    return result("LAND_RECORD_AGE", "WARN", "result.land.dateUnreadable", [], ["confirm_land_date"]);
  }

  const stale = ages.filter(({ ageDays }) => ageDays > config.landRecordMaxAgeDays || ageDays < 0);
  if (stale.length > 0) {
    const futureDate = stale.some(({ ageDays }) => ageDays < 0);
    return result(
      "LAND_RECORD_AGE",
      "WARN",
      futureDate ? "result.land.dateInFuture" : "result.land.recordOld",
      stale.map(({ documentId }) => `${documentId}:extractDate`),
      ["confirm_land_record_freshness"],
      { maxAgeDays: config.landRecordMaxAgeDays },
    );
  }
  return result(
    "LAND_RECORD_AGE",
    "OK",
    "result.land.recordCurrent",
    ages.map(({ documentId }) => `${documentId}:extractDate`),
    [],
    { maxAgeDays: config.landRecordMaxAgeDays },
  );
}

function checkReportingWindow(
  config: SchemeConfig,
  serverNow: Date,
  lossOccurredAt: Date | null,
): CheckResult {
  if (!lossOccurredAt || !Number.isFinite(lossOccurredAt.getTime()) || lossOccurredAt.getTime() > serverNow.getTime()) {
    return result(
      "REPORTING_WINDOW_72H",
      "WARN",
      "result.reporting.notStarted",
      [],
      ["start_loss_timer", "call_helpline"],
      { hours: config.reportingWindowHours, helpline: config.reportingHelpline },
    );
  }
  const deadline = lossOccurredAt.getTime() + config.reportingWindowHours * 3_600_000;
  const remainingMs = deadline - serverNow.getTime();
  if (remainingMs <= 0) {
    return result(
      "REPORTING_WINDOW_72H",
      "HIGH",
      "result.reporting.windowPassed",
      ["case:lossOccurredAt"],
      ["call_helpline"],
      { helpline: config.reportingHelpline },
    );
  }
  const remainingHours = Math.ceil(remainingMs / 3_600_000);
  const severity = "WARN";
  return result(
    "REPORTING_WINDOW_72H",
    severity,
    remainingMs <= 24 * 3_600_000 ? "result.reporting.lessThanDay" : "result.reporting.timeRemaining",
    ["case:lossOccurredAt"],
    ["call_helpline"],
    { remainingHours, helpline: config.reportingHelpline },
  );
}

export function runChecks(
  documents: ConfirmedDocument[],
  config: SchemeConfig,
  options: RunOptions,
): CheckResult[] {
  const results = [
    checkNamesAcrossDocuments(documents, config),
    checkIfscAndBankDetails(documents),
    checkSurveyNumbers(documents),
    checkInsuredArea(documents),
    checkCropNames(documents),
    checkLandRecordAge(documents, config, options.serverNow),
    checkReportingWindow(config, options.serverNow, options.lossOccurredAt),
  ];
  return results.map((item) => CheckResultSchema.parse(item));
}
