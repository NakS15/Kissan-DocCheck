import { z } from "zod";

/**
 * Zod schemas for LLM/vision extraction output and for check results.
 *
 * RULES (enforce in the extraction prompt AND here):
 * - Copy names EXACTLY as printed, in the original script. Never translate or "fix" spelling.
 * - NEVER output a full Aadhaar number. Only the last 4 digits, or null.
 * - If unreadable, return null with low confidence. Never guess.
 * - Extraction output is a SUGGESTION: the user confirms every field before it is saved.
 */

/* ---------- helpers ---------- */

/** Reject any string containing a 12-digit run (Aadhaar-like), with or without spaces/dashes. */
const NO_AADHAAR_LIKE = (s: string) => !/(?:\d[\s-]?){12}/.test(s);

const safeText = z
  .string()
  .trim()
  .max(300)
  .refine(NO_AADHAAR_LIKE, "Looks like a full Aadhaar number; must be masked");

/** A value the model read from a document, with its confidence and the text it saw. */
const field = <T extends z.ZodTypeAny>(inner: T) =>
  z.object({
    value: inner.nullable(),
    confidence: z.number().min(0).max(1),
    /** Raw text span as printed, for the review screen. */
    sourceText: safeText.nullable().default(null),
  });

export const DocumentType = z.enum([
  "AADHAAR_MASKED",
  "BANK_PASSBOOK",
  "LAND_RECORD_7_12", // Maharashtra 7/12 (Satbara) extract; add 8A etc. later
  "PMFBY_POLICY_RECEIPT",
  "SOWING_DECLARATION",
]);
export type DocumentType = z.infer<typeof DocumentType>;

const ifsc = z.string().regex(/^[A-Z]{4}0[A-Z0-9]{6}$/, "Invalid IFSC");
const last4 = z.string().regex(/^\d{4}$/, "Exactly 4 digits");
const season = z.enum(["KHARIF", "RABI", "SUMMER"]);

/* ---------- per-document extraction payloads ---------- */

export const AadhaarMaskedExtraction = z.object({
  documentType: z.literal("AADHAAR_MASKED"),
  name: field(safeText),
  nameLocalScript: field(safeText), // e.g. Devanagari line, if present
  aadhaarLast4: field(last4),
});

export const BankPassbookExtraction = z.object({
  documentType: z.literal("BANK_PASSBOOK"),
  accountHolderName: field(safeText),
  accountNumberLast4: field(last4),
  ifsc: field(ifsc),
  bankName: field(safeText),
  branch: field(safeText),
});

export const LandRecord712Extraction = z.object({
  documentType: z.literal("LAND_RECORD_7_12"),
  /** A 7/12 can list several holders; keep each separately, in printed order. */
  holderNames: z.array(field(safeText)).max(30),
  surveyOrGatNumber: field(safeText), // e.g. "123/1A" or "Gat 45"
  village: field(safeText),
  taluka: field(safeText),
  district: field(safeText),
  /** Printed area string exactly as shown (e.g. "0.82.00 H.R"); parse deterministically in code. */
  areaRaw: field(safeText),
  extractDate: field(z.string().regex(/^\d{4}-\d{2}-\d{2}$/)), // ISO
  cropsListed: z.array(field(safeText)).max(20).default([]),
});

export const PolicyReceiptExtraction = z.object({
  documentType: z.literal("PMFBY_POLICY_RECEIPT"),
  applicationOrPolicyNumber: field(safeText),
  farmerName: field(safeText),
  insuredCrop: field(safeText),
  insuredAreaRaw: field(safeText), // parse to hectares deterministically
  season: field(season),
  seasonYear: field(z.number().int().min(2016).max(2100)),
  surveyOrGatNumber: field(safeText),
  premiumPaidPaise: field(z.number().int().nonnegative()), // integer paise, never floats
});

export const SowingDeclarationExtraction = z.object({
  documentType: z.literal("SOWING_DECLARATION"),
  farmerName: field(safeText),
  crop: field(safeText),
  sownAreaRaw: field(safeText),
  surveyOrGatNumber: field(safeText),
  declarationDate: field(z.string().regex(/^\d{4}-\d{2}-\d{2}$/)),
});

export const DocumentExtraction = z.discriminatedUnion("documentType", [
  AadhaarMaskedExtraction,
  BankPassbookExtraction,
  LandRecord712Extraction,
  PolicyReceiptExtraction,
  SowingDeclarationExtraction,
]);
export type DocumentExtraction = z.infer<typeof DocumentExtraction>;

/** Wrapper returned by /lib/ai/extractDocument. */
export const ExtractionEnvelope = z.object({
  extraction: DocumentExtraction.nullable(),
  /** Set when the image is unusable (blurry, cropped, not the expected document). */
  unreadableReason: z
    .enum(["BLURRY", "CROPPED", "WRONG_DOCUMENT", "TOO_DARK", "OTHER"])
    .nullable(),
  modelId: z.string(),
  promptVersion: z.string(),
  /** True if ANY required field has confidence < threshold; forces the review screen. */
  needsHumanReview: z.boolean(),
});
export type ExtractionEnvelope = z.infer<typeof ExtractionEnvelope>;

/* ---------- check results (output of the deterministic engine) ---------- */

export const Severity = z.enum(["OK", "WARN", "HIGH", "CRITICAL"]);

export const CheckId = z.enum([
  "NAME_ACROSS_DOCUMENTS",
  "IFSC_FORMAT",
  "INSURED_AREA_VS_LAND_AREA",
  "INSURED_CROP_VS_SOWN_CROP",
  "SURVEY_NUMBER_MATCH",
  "LAND_RECORD_AGE",
  "REPORTING_WINDOW_72H",
]);

export const CheckResult = z.object({
  checkId: CheckId,
  severity: Severity,
  /** i18n key; UI renders in mr/hi/en. Never ship raw English to the farmer. */
  messageKey: z.string(),
  /** Values for ICU placeholders in the message (document names, values shown). */
  params: z.record(z.string(), z.union([z.string(), z.number()])).default({}),
  /** e.g. "get_correction_at_source", "possible_mutation_or_tenancy_proof" */
  hints: z.array(z.string()).default([]),
  /** Which documents/fields this result is about, for highlighting on the review screen. */
  sources: z.array(z.string()).default([]),
});
export type CheckResult = z.infer<typeof CheckResult>;
