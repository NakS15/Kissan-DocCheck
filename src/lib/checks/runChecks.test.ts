import assert from "node:assert/strict";
import test from "node:test";
import { PMFBY_MAHARASHTRA_CONFIG } from "./config/pmfby-maharashtra-2026-12-06.ts";
import { runChecks, type ConfirmedDocument } from "./runChecks.ts";
import type { DocumentExtraction } from "../schemas/documents.ts";

function field<T extends string | number>(value: T | null, confidence = 0.99) {
  return { value, confidence, sourceText: value === null ? null : String(value) };
}

function document(documentId: string, extraction: DocumentExtraction): ConfirmedDocument {
  return { documentId, type: extraction.documentType, extraction };
}

function baselineDocuments(): ConfirmedDocument[] {
  return [
    document("bank-1", {
      documentType: "BANK_PASSBOOK",
      accountHolderName: field("Kalpana Demo Patil"),
      accountNumberLast4: field("1234"),
      ifsc: field("ABCD0123456"),
      bankName: field("Demo Bank"),
      branch: field("Sample Branch"),
    }),
    document("land-1", {
      documentType: "LAND_RECORD_7_12",
      holderNames: [field("Kalpana Demo Patil")],
      surveyOrGatNumber: field("123/1A"),
      village: field("Sample Village"),
      taluka: field("Sample Taluka"),
      district: field("Sample District"),
      areaRaw: field("1.00.00 H.R"),
      extractDate: field("2026-11-01"),
      cropsListed: [field("सोयाबीन")],
    }),
    document("policy-1", {
      documentType: "PMFBY_POLICY_RECEIPT",
      applicationOrPolicyNumber: field("SYNTHETIC-POLICY-1"),
      farmerName: field("Kalpana Demo Patil"),
      insuredCrop: field("Soybean"),
      insuredAreaRaw: field("0.82.00 H.R"),
      season: field("KHARIF"),
      seasonYear: field(2026),
      surveyOrGatNumber: field("Gat No. 123 / 1 A"),
      premiumPaidPaise: field(0),
    }),
    document("sowing-1", {
      documentType: "SOWING_DECLARATION",
      farmerName: field("Kalpana Demo Patil"),
      crop: field("सोयाबीन"),
      sownAreaRaw: field("0.82.00 H.R"),
      surveyOrGatNumber: field("123/1A"),
      declarationDate: field("2026-06-10"),
    }),
  ];
}

const now = new Date("2026-12-06T12:00:00.000Z");
const options = { serverNow: now, lossOccurredAt: new Date("2026-12-06T10:00:00.000Z") };

test("returns all seven deterministic checks with clean document data", () => {
  const checks = runChecks(baselineDocuments(), PMFBY_MAHARASHTRA_CONFIG, options);
  assert.deepEqual(checks.map(({ checkId }) => checkId), [
    "NAME_ACROSS_DOCUMENTS",
    "IFSC_FORMAT",
    "SURVEY_NUMBER_MATCH",
    "INSURED_AREA_VS_LAND_AREA",
    "INSURED_CROP_VS_SOWN_CROP",
    "LAND_RECORD_AGE",
    "REPORTING_WINDOW_72H",
  ]);
  assert.equal(checks.find(({ checkId }) => checkId === "NAME_ACROSS_DOCUMENTS")?.severity, "OK");
  assert.equal(checks.find(({ checkId }) => checkId === "INSURED_CROP_VS_SOWN_CROP")?.severity, "OK");
});

test("uses the best of multiple 7/12 holders and flags mutation/tenancy when none match", () => {
  const docs = baselineDocuments();
  const land = docs.find((entry) => entry.type === "LAND_RECORD_7_12");
  assert.ok(land && land.extraction.documentType === "LAND_RECORD_7_12");
  land.extraction.holderNames = [
    field("Unrelated Synthetic Person"),
    field("Kalpana Demo Patil"),
  ];
  const passing = runChecks(docs, PMFBY_MAHARASHTRA_CONFIG, options)
    .find(({ checkId }) => checkId === "NAME_ACROSS_DOCUMENTS");
  assert.equal(passing?.severity, "OK");

  land.extraction.holderNames = [field("Unrelated Synthetic Person")];
  const mismatch = runChecks(docs, PMFBY_MAHARASHTRA_CONFIG, options)
    .find(({ checkId }) => checkId === "NAME_ACROSS_DOCUMENTS");
  assert.equal(mismatch?.severity, "CRITICAL");
  assert.ok(mismatch?.hints.includes("possible_mutation_or_tenancy_proof"));
});

test("flags incomplete bank data, survey mismatch, excessive insured area, and crop mismatch", () => {
  const docs = baselineDocuments();
  const bank = docs.find((entry) => entry.type === "BANK_PASSBOOK");
  assert.ok(bank && bank.extraction.documentType === "BANK_PASSBOOK");
  bank.extraction.ifsc.value = "bad";
  bank.extraction.branch.value = null;
  const land = docs.find((entry) => entry.type === "LAND_RECORD_7_12");
  assert.ok(land && land.extraction.documentType === "LAND_RECORD_7_12");
  land.extraction.surveyOrGatNumber.value = "999";
  const policy = docs.find((entry) => entry.type === "PMFBY_POLICY_RECEIPT");
  assert.ok(policy && policy.extraction.documentType === "PMFBY_POLICY_RECEIPT");
  policy.extraction.insuredAreaRaw.value = "2.00.00 H.R";
  policy.extraction.insuredCrop.value = "Cotton";

  const checks = runChecks(docs, PMFBY_MAHARASHTRA_CONFIG, options);
  assert.equal(checks.find(({ checkId }) => checkId === "IFSC_FORMAT")?.severity, "HIGH");
  assert.equal(checks.find(({ checkId }) => checkId === "SURVEY_NUMBER_MATCH")?.severity, "HIGH");
  assert.equal(checks.find(({ checkId }) => checkId === "INSURED_AREA_VS_LAND_AREA")?.severity, "HIGH");
  assert.equal(checks.find(({ checkId }) => checkId === "INSURED_CROP_VS_SOWN_CROP")?.severity, "HIGH");
});

test("warns for unreadable areas, stale land records, and an unstarted or expired reporting window", () => {
  const docs = baselineDocuments();
  const policy = docs.find((entry) => entry.type === "PMFBY_POLICY_RECEIPT");
  assert.ok(policy && policy.extraction.documentType === "PMFBY_POLICY_RECEIPT");
  policy.extraction.insuredAreaRaw.value = "0.82";
  const land = docs.find((entry) => entry.type === "LAND_RECORD_7_12");
  assert.ok(land && land.extraction.documentType === "LAND_RECORD_7_12");
  land.extraction.extractDate.value = "2024-01-01";

  let checks = runChecks(docs, PMFBY_MAHARASHTRA_CONFIG, {
    serverNow: now,
    lossOccurredAt: null,
  });
  assert.equal(checks.find(({ checkId }) => checkId === "INSURED_AREA_VS_LAND_AREA")?.severity, "WARN");
  assert.equal(checks.find(({ checkId }) => checkId === "LAND_RECORD_AGE")?.severity, "WARN");
  assert.equal(checks.find(({ checkId }) => checkId === "REPORTING_WINDOW_72H")?.severity, "WARN");

  checks = runChecks(docs, PMFBY_MAHARASHTRA_CONFIG, {
    serverNow: now,
    lossOccurredAt: new Date("2026-12-01T00:00:00.000Z"),
  });
  assert.equal(checks.find(({ checkId }) => checkId === "REPORTING_WINDOW_72H")?.severity, "HIGH");
});

test("bases the reporting reminder on the event time without claiming a safe deadline", () => {
  const reporting = (lossOccurredAt: Date | null) => runChecks(
    baselineDocuments(),
    PMFBY_MAHARASHTRA_CONFIG,
    { serverNow: now, lossOccurredAt },
  ).find(({ checkId }) => checkId === "REPORTING_WINDOW_72H");

  const recent = reporting(new Date(now.getTime() - 3_600_000));
  assert.equal(recent?.severity, "WARN");
  assert.equal(recent?.params.remainingHours, 71);
  assert.equal(reporting(new Date(now.getTime() - 72 * 3_600_000))?.severity, "HIGH");
  assert.equal(reporting(new Date(now.getTime() + 3_600_000))?.messageKey, "result.reporting.notStarted");
  assert.equal(reporting(null)?.messageKey, "result.reporting.notStarted");
});
