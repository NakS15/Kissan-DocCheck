import type { DocumentType } from "@/lib/schemas/documents";

export const PMFBY_MAHARASHTRA_CONFIG = {
  version: "pmfby-maharashtra-2026-12-06.v2",
  verifiedOn: "2026-12-06",
  sourceUrls: [
    "https://pmfby.gov.in/pdf/Operational_Guidelines.pdf",
    "https://pmfby.gov.in/contact",
  ],
  supportedDocuments: [
    "AADHAAR_MASKED",
    "BANK_PASSBOOK",
    "LAND_RECORD_7_12",
    "PMFBY_POLICY_RECEIPT",
    "SOWING_DECLARATION",
  ] satisfies readonly DocumentType[],
  reportingWindowHours: 72,
  reportingHelpline: "14447",
  landRecordMaxAgeDays: 365,
  landRecordAgeBasis:
    "A configurable DocCheck freshness warning, not a PMFBY eligibility rule. Confirm the local threshold with enrolment operators.",
  nameMatch: {
    closeTokenSimilarity: 0.75,
  },
} as const;

export type SchemeConfig = typeof PMFBY_MAHARASHTRA_CONFIG;
