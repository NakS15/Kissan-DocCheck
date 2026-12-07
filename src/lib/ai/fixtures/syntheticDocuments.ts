import type { DocumentExtraction, DocumentType } from "../../schemas/documents.ts";

type FieldValue = string | number | null;
type SourceRegion = { x: number; y: number; width: number; height: number };

export type SyntheticDocumentFixture = {
  id: string;
  documentType: DocumentType;
  extraction: DocumentExtraction;
  sourceRegions: Record<string, SourceRegion>;
};

const people = [
  { latin: "Test Farmer Alpha", local: "नमुना शेतकरी अ", village: "नमुना गाव अ" },
  { latin: "Sample Farmer Beta", local: "नमुना शेतकरी ब", village: "नमुना गाव ब" },
  { latin: "Demo Farmer Gamma", local: "नमुना शेतकरी क", village: "नमुना गाव क" },
  { latin: "Practice Farmer Delta", local: "नमुना शेतकरी ड", village: "नमुना गाव ड" },
  { latin: "Synthetic Farmer Epsilon", local: "नमुना शेतकरी ई", village: "नमुना गाव ई" },
] as const;

function field<T extends FieldValue>(value: T, sourceText: string | null = String(value)) {
  return { value, confidence: 0.97, sourceText };
}

function regions(names: string[]): Record<string, SourceRegion> {
  return Object.fromEntries(
    names.map((name, index) => [
      name,
      {
        x: 0.08,
        y: Math.min(0.86, 0.12 + index * 0.09),
        width: 0.82,
        height: 0.06,
      },
    ]),
  );
}

function aadhaarFixture(index: number, person: (typeof people)[number]): SyntheticDocumentFixture {
  return {
    id: `aadhaar-${String(index + 1).padStart(2, "0")}`,
    documentType: "AADHAAR_MASKED",
    extraction: {
      documentType: "AADHAAR_MASKED",
      name: field(person.latin),
      nameLocalScript: field(person.local, person.local),
      aadhaarLast4: field(String(1001 + index)),
    },
    sourceRegions: regions(["name", "nameLocalScript", "aadhaarLast4"]),
  };
}

function bankFixture(index: number, person: (typeof people)[number]): SyntheticDocumentFixture {
  return {
    id: `bank-${String(index + 1).padStart(2, "0")}`,
    documentType: "BANK_PASSBOOK",
    extraction: {
      documentType: "BANK_PASSBOOK",
      accountHolderName: field(person.latin),
      accountNumberLast4: field(String(2001 + index)),
      ifsc: field(`TEST0${String(123450 + index)}`),
      bankName: field(`Synthetic Bank ${index + 1}`),
      branch: field(`Sample Branch ${index + 1}`),
    },
    sourceRegions: regions(["accountHolderName", "accountNumberLast4", "ifsc", "bankName", "branch"]),
  };
}

function landFixture(index: number, person: (typeof people)[number]): SyntheticDocumentFixture {
  const holder = index === 0 ? person.latin : person.local;
  return {
    id: `land-${String(index + 1).padStart(2, "0")}`,
    documentType: "LAND_RECORD_7_12",
    extraction: {
      documentType: "LAND_RECORD_7_12",
      holderNames: [field(holder, holder)],
      surveyOrGatNumber: field(`${101 + index}/1A`),
      village: field(person.village, person.village),
      taluka: field(`नमुना तालुका ${index + 1}`, `नमुना तालुका ${index + 1}`),
      district: field("नमुना जिल्हा", "नमुना जिल्हा"),
      areaRaw: field(`${index}.80.00 H.R`),
      extractDate: field("2026-07-15"),
      cropsListed: [field("सोयाबीन", "सोयाबीन")],
    },
    sourceRegions: regions([
      "holderNames.0",
      "surveyOrGatNumber",
      "village",
      "taluka",
      "district",
      "areaRaw",
      "extractDate",
      "cropsListed.0",
    ]),
  };
}

function policyFixture(index: number, person: (typeof people)[number]): SyntheticDocumentFixture {
  const name = index === 0 ? `${person.latin} Demo` : person.latin;
  return {
    id: `policy-${String(index + 1).padStart(2, "0")}`,
    documentType: "PMFBY_POLICY_RECEIPT",
    extraction: {
      documentType: "PMFBY_POLICY_RECEIPT",
      applicationOrPolicyNumber: field(`SYNTHETIC-POLICY-${String(index + 1).padStart(2, "0")}`),
      farmerName: field(name),
      insuredCrop: field("Soybean"),
      insuredAreaRaw: field("0.80.00 H.R"),
      season: field("KHARIF"),
      seasonYear: field(2026),
      surveyOrGatNumber: field(`${101 + index}/1A`),
      premiumPaidPaise: field(12_345 + index),
    },
    sourceRegions: regions([
      "applicationOrPolicyNumber",
      "farmerName",
      "insuredCrop",
      "insuredAreaRaw",
      "season",
      "seasonYear",
      "surveyOrGatNumber",
      "premiumPaidPaise",
    ]),
  };
}

function sowingFixture(index: number, person: (typeof people)[number]): SyntheticDocumentFixture {
  return {
    id: `sowing-${String(index + 1).padStart(2, "0")}`,
    documentType: "SOWING_DECLARATION",
    extraction: {
      documentType: "SOWING_DECLARATION",
      farmerName: field(person.latin),
      crop: field("सोयाबीन", "सोयाबीन"),
      sownAreaRaw: field("0.80.00 H.R"),
      surveyOrGatNumber: field(`${101 + index}/1A`),
      declarationDate: field("2026-06-20"),
    },
    sourceRegions: regions(["farmerName", "crop", "sownAreaRaw", "surveyOrGatNumber", "declarationDate"]),
  };
}

export const SYNTHETIC_DOCUMENT_FIXTURES: readonly SyntheticDocumentFixture[] = people.flatMap(
  (person, index) => [
    aadhaarFixture(index, person),
    bankFixture(index, person),
    landFixture(index, person),
    policyFixture(index, person),
    sowingFixture(index, person),
  ],
);

export function getSyntheticFixture(
  documentType: DocumentType,
  fixtureId?: string,
): SyntheticDocumentFixture {
  const candidates = SYNTHETIC_DOCUMENT_FIXTURES.filter((fixture) => fixture.documentType === documentType);
  const fixture = fixtureId
    ? candidates.find((candidate) => candidate.id === fixtureId)
    : candidates[0];
  if (!fixture) throw new Error(`No synthetic fixture found for ${documentType}.`);
  return fixture;
}

