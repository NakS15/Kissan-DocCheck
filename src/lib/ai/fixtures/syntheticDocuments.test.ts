import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { SYNTHETIC_DOCUMENT_FIXTURES } from "./syntheticDocuments.ts";
import { PMFBY_MAHARASHTRA_CONFIG } from "../../checks/config/pmfby-maharashtra-2026-12-06.ts";
import { runChecks } from "../../checks/runChecks.ts";
import {
  DocumentType,
  ExtractionEnvelope,
  type DocumentType as DocumentTypeValue,
} from "../../schemas/documents.ts";

function fieldValues(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(fieldValues);
  if (typeof value === "object" && value !== null && "value" in value) {
    return fieldValues(value.value);
  }
  return value;
}

test("provides at least five validated synthetic fixtures for each document type", () => {
  for (const documentType of DocumentType.options) {
    const fixtures = SYNTHETIC_DOCUMENT_FIXTURES.filter((fixture) => fixture.documentType === documentType);
    assert.ok(fixtures.length >= 5, `${documentType} needs five synthetic fixtures`);
    for (const fixture of fixtures) {
      assert.equal(fixture.extraction.documentType, documentType);
      const envelope = ExtractionEnvelope.safeParse({
        extraction: fixture.extraction,
        unreadableReason: null,
        modelId: "fixture",
        promptVersion: "fixture.v1",
        needsHumanReview: false,
      });
      assert.equal(envelope.success, true, fixture.id);
    }
  }
});

test("includes synthetic 7/12 values in Marathi script", () => {
  const landRecords = SYNTHETIC_DOCUMENT_FIXTURES.filter(
    (fixture) => fixture.documentType === "LAND_RECORD_7_12",
  );
  assert.ok(landRecords.some((fixture) => {
    const extraction = fixture.extraction;
    return extraction.documentType === "LAND_RECORD_7_12" &&
      extraction.holderNames.some(({ value }) => value?.includes("नमुना"));
  }));
});

test("keeps sample document expected values aligned with the mock extraction fixtures", async () => {
  const expectedCase = JSON.parse(
    await readFile(new URL("../../../../e2e/synthetic-case.expected.json", import.meta.url), "utf8"),
  ) as { documents: Partial<Record<DocumentTypeValue, Record<string, unknown>>> };

  for (const documentType of DocumentType.options) {
    const expected = expectedCase.documents[documentType];
    assert.ok(expected, `Expected values missing for ${documentType}`);
    const fixture = SYNTHETIC_DOCUMENT_FIXTURES.find(
      (candidate) => candidate.documentType === documentType,
    );
    assert.ok(fixture, `Mock extraction fixture missing for ${documentType}`);

    const actualValues = Object.fromEntries(
      Object.entries(fixture.extraction)
        .filter(([key]) => key !== "documentType")
        .map(([key, value]) => [key, fieldValues(value)]),
    );
    const expectedValues = Object.fromEntries(
      Object.entries(expected).filter(([key]) => key !== "ifscStatus"),
    );
    assert.deepEqual(actualValues, expectedValues, documentType);
  }
});

test("positive and negative synthetic pilot cases produce their expected checks", async () => {
  const cases = JSON.parse(
    await readFile(new URL("../../../../e2e/synthetic-pilot-cases.json", import.meta.url), "utf8"),
  ) as {
    evaluatedAt: string;
    cases: Record<string, { policyImage: string; policyFarmerName: string; expectedChecks: Record<string, string> }>;
  };

  for (const [name, scenario] of Object.entries(cases.cases)) {
    const policyImage = await readFile(new URL(`../../../../e2e/${scenario.policyImage}`, import.meta.url), "utf8");
    assert.ok(policyImage.includes(`>${scenario.policyFarmerName}</text>`), `${name} policy must show its expected name`);
    const documents = DocumentType.options.map((type) => {
      const fixture = SYNTHETIC_DOCUMENT_FIXTURES.find((candidate) => candidate.documentType === type);
      assert.ok(fixture, `Missing ${type} fixture`);
      const extraction = structuredClone(fixture.extraction);
      if (extraction.documentType === "PMFBY_POLICY_RECEIPT") {
        extraction.farmerName.value = scenario.policyFarmerName;
        extraction.farmerName.sourceText = scenario.policyFarmerName;
      }
      return { documentId: fixture.id, type, extraction };
    });
    const results = runChecks(documents, PMFBY_MAHARASHTRA_CONFIG, {
      serverNow: new Date(cases.evaluatedAt),
      lossOccurredAt: null,
    });
    assert.deepEqual(
      Object.fromEntries(results.map(({ checkId, severity }) => [checkId, severity])),
      scenario.expectedChecks,
      name,
    );
  }
});
