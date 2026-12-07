import { readFile } from "node:fs/promises";
import { isDeepStrictEqual } from "node:util";
import { chromium } from "playwright";
import { extractDocument } from "../src/lib/ai/extractDocument.ts";
import { SYNTHETIC_DOCUMENT_FIXTURES } from "../src/lib/ai/fixtures/syntheticDocuments.ts";
import { createOllamaProvider } from "../src/lib/ai/providers/ollama.ts";
import { PMFBY_MAHARASHTRA_CONFIG } from "../src/lib/checks/config/pmfby-maharashtra-2026-12-06.ts";
import { runChecks } from "../src/lib/checks/runChecks.ts";
import { DocumentType, type DocumentType as DocumentTypeValue } from "../src/lib/schemas/documents.ts";

const fixtureFiles: Record<DocumentTypeValue, string> = {
  AADHAAR_MASKED: "../e2e/fixtures-synthetic-aadhaar.svg",
  BANK_PASSBOOK: "../e2e/fixtures-synthetic-bank.svg",
  LAND_RECORD_7_12: "../e2e/fixtures-synthetic-land-record.svg",
  PMFBY_POLICY_RECEIPT: "../e2e/fixtures-synthetic-policy.svg",
  SOWING_DECLARATION: "../e2e/fixtures-synthetic-sowing.svg",
};

type Scenario = {
  name: string;
  documentType: DocumentTypeValue;
  style?: string;
  fixtureFile?: string;
  replace?: [string, string];
  expectedOverrides?: Record<string, unknown>;
  requireHumanReview?: boolean;
  expectSurveyConflict?: boolean;
  pilotCase?: "positive" | "negative";
};

const stressScenarios: Scenario[] = [
  { name: "bank-blurred", documentType: "BANK_PASSBOOK", style: "filter: blur(1.5px)" },
  { name: "bank-rotated", documentType: "BANK_PASSBOOK", style: "transform: scale(0.9) rotate(5deg)" },
  { name: "bank-low-light", documentType: "BANK_PASSBOOK", style: "filter: brightness(0.4)" },
  { name: "marathi-land", documentType: "LAND_RECORD_7_12" },
  {
    name: "bank-missing-ifsc",
    documentType: "BANK_PASSBOOK",
    replace: [">TEST0123450<", "><"],
    expectedOverrides: { ifsc: null },
    requireHumanReview: true,
  },
  {
    name: "policy-conflicting-survey",
    documentType: "PMFBY_POLICY_RECEIPT",
    replace: [">101/1A<", ">999/2B<"],
    expectedOverrides: { surveyOrGatNumber: "999/2B" },
    expectSurveyConflict: true,
  },
];

const pilotScenarios: Scenario[] = [
  {
    name: "positive-policy",
    documentType: "PMFBY_POLICY_RECEIPT",
    fixtureFile: "../e2e/fixtures-synthetic-policy-positive.svg",
    expectedOverrides: { farmerName: "Test Farmer Alpha" },
    pilotCase: "positive",
  },
  { name: "negative-policy", documentType: "PMFBY_POLICY_RECEIPT", pilotCase: "negative" },
];

function fieldValues(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(fieldValues);
  if (typeof value === "object" && value !== null && "value" in value) {
    return fieldValues(value.value);
  }
  return value;
}

async function main(): Promise<void> {
  const expectedCase = JSON.parse(
    await readFile(new URL("../e2e/synthetic-case.expected.json", import.meta.url), "utf8"),
  ) as { documents: Partial<Record<DocumentTypeValue, Record<string, unknown>>> };
  const expectedPilot = JSON.parse(
    await readFile(new URL("../e2e/synthetic-pilot-cases.json", import.meta.url), "utf8"),
  ) as { evaluatedAt: string; cases: Record<"positive" | "negative", { expectedChecks: Record<string, string> }> };
  const provider = createOllamaProvider();
  const browser = await chromium.launch({ headless: true });
  let matches = 0;
  let total = 0;

  const requestedType = process.argv[2];
  const scenarios: Scenario[] = requestedType === "--stress" ? stressScenarios
    : requestedType === "--pilot" ? pilotScenarios
      : (requestedType ? [DocumentType.parse(requestedType)] : DocumentType.options)
        .map((documentType) => ({ name: documentType, documentType }));
  let failures = 0;

  try {
    const page = await browser.newPage({ viewport: { width: 1000, height: 1400 } });
    for (const scenario of scenarios) {
      const { documentType } = scenario;
      const expected = expectedCase.documents[documentType];
      if (!expected) throw new Error(`Expected values missing for ${documentType}.`);
      let svg = await readFile(new URL(scenario.fixtureFile ?? fixtureFiles[documentType], import.meta.url), "utf8");
      if (scenario.replace) {
        const [before, after] = scenario.replace;
        if (svg.split(before).length !== 2) throw new Error(`Expected one occurrence of ${before} in ${scenario.name}.`);
        svg = svg.replace(before, after);
      }
      await page.setContent(
        `<html><head><style>html,body{margin:0;width:100%;height:100%;} svg{${scenario.style ?? ""}}</style></head><body>${svg}</body></html>`,
      );
      const image = await page.screenshot({ type: "jpeg", quality: 94, fullPage: true });
      const result = await extractDocument(documentType, image, provider);
      const actual = result.envelope.extraction
        ? Object.fromEntries(
          Object.entries(result.envelope.extraction)
            .filter(([key]) => key !== "documentType")
            .map(([key, value]) => [key, fieldValues(value)]),
        )
        : {};
      const expectedFields = Object.fromEntries(
        Object.entries(expected).filter(([key]) => key !== "ifscStatus"),
      );
      Object.assign(expectedFields, scenario.expectedOverrides);
      const mismatches = Object.entries(expectedFields)
        .filter(([key, value]) => !isDeepStrictEqual(actual[key], value));

      total += Object.keys(expectedFields).length;
      matches += Object.keys(expectedFields).length - mismatches.length;
      if (mismatches.length) failures += 1;
      console.log(
        `${scenario.name}: ${Object.keys(expectedFields).length - mismatches.length}/${Object.keys(expectedFields).length} exact; ` +
        `${result.usage.durationMs} ms; attempts=${result.usage.attempts}; ` +
        `unreadable=${result.envelope.unreadableReason ?? "none"}; humanReview=${result.envelope.needsHumanReview}`,
      );
      for (const [field, expectedValue] of mismatches) {
        console.log(
          `  MISMATCH ${field}: expected ${JSON.stringify(expectedValue)}, got ${field in actual ? JSON.stringify(actual[field]) : "<missing>"}`,
        );
      }
      if (scenario.requireHumanReview && !result.envelope.needsHumanReview) {
        console.log("  FAIL: missing field was not flagged for human review");
        failures += 1;
      }
      if (scenario.expectSurveyConflict) {
        const land = SYNTHETIC_DOCUMENT_FIXTURES.find((fixture) => fixture.id === "land-01");
        if (!land) throw new Error("Missing synthetic land fixture.");
        const policy = result.envelope.extraction;
        const severity = policy && runChecks([
          { documentId: "land", type: land.documentType, extraction: land.extraction },
          { documentId: "policy", type: documentType, extraction: policy },
        ], PMFBY_MAHARASHTRA_CONFIG, {
          serverNow: new Date("2026-12-06T12:00:00.000Z"),
          lossOccurredAt: null,
        }).find((check) => check.checkId === "SURVEY_NUMBER_MATCH")?.severity;
        console.log(`  survey conflict check: ${severity ?? "not evaluated"} (expected HIGH)`);
        if (severity !== "HIGH") failures += 1;
      }
      if (scenario.pilotCase) {
        const policy = result.envelope.extraction;
        if (!policy) {
          console.log("  FAIL: no policy extraction for the pilot checks");
          failures += 1;
          continue;
        }
        const sharedDocuments = DocumentType.options
          .filter((type) => type !== "PMFBY_POLICY_RECEIPT")
          .map((type) => {
            const fixture = SYNTHETIC_DOCUMENT_FIXTURES.find((candidate) => candidate.documentType === type);
            if (!fixture) throw new Error(`Missing synthetic ${type} fixture.`);
            return { documentId: fixture.id, type, extraction: fixture.extraction };
          });
        const checks = runChecks([
          ...sharedDocuments,
          { documentId: "policy", type: documentType, extraction: policy },
        ], PMFBY_MAHARASHTRA_CONFIG, {
          serverNow: new Date(expectedPilot.evaluatedAt),
          lossOccurredAt: null,
        });
        const expectedChecks = expectedPilot.cases[scenario.pilotCase].expectedChecks;
        for (const check of checks) {
          if (check.severity !== expectedChecks[check.checkId]) {
            console.log(`  MISMATCH check ${check.checkId}: expected ${expectedChecks[check.checkId]}, got ${check.severity}`);
            failures += 1;
          }
        }
        console.log(`  checks: ${checks.filter((check) => check.severity === expectedChecks[check.checkId]).length}/${checks.length} expected; shared documents use mock fields`);
      }
    }
  } finally {
    await browser.close();
  }

  console.log(`\nModel: ${provider.modelId}; exact fields: ${matches}/${total}`);
  if (failures) process.exitCode = 1;
}

await main();
