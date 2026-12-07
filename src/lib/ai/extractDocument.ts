import { z } from "zod";
import {
  AadhaarMaskedExtraction,
  BankPassbookExtraction,
  DocumentExtraction,
  ExtractionEnvelope,
  LandRecord712Extraction,
  PolicyReceiptExtraction,
  SowingDeclarationExtraction,
  type DocumentType,
  type ExtractionEnvelope as ExtractionEnvelopeType,
} from "../schemas/documents.ts";
import { extractionPrompts } from "./prompts/v2/index.ts";
import { sourceRegionsSchema } from "./sourceRegions.ts";
import type { AiUsage, SourceRegion, VisionProvider } from "./types.ts";

const documentSchemas = {
  AADHAAR_MASKED: AadhaarMaskedExtraction,
  BANK_PASSBOOK: BankPassbookExtraction,
  LAND_RECORD_7_12: LandRecord712Extraction,
  PMFBY_POLICY_RECEIPT: PolicyReceiptExtraction,
  SOWING_DECLARATION: SowingDeclarationExtraction,
} satisfies Record<DocumentType, z.ZodType<DocumentExtraction>>;

const modelPayloadSchema = z.object({
  extraction: DocumentExtraction.nullable(),
  unreadableReason: z.enum(["BLURRY", "CROPPED", "WRONG_DOCUMENT", "TOO_DARK", "OTHER"]).nullable(),
  sourceRegions: sourceRegionsSchema.default({}),
});

const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
const CONFIDENCE_REVIEW_THRESHOLD = 0.75;

export type ExtractionResult = {
  envelope: ExtractionEnvelopeType;
  sourceRegions: Record<string, SourceRegion>;
  usage: AiUsage;
};

function issueSummary(error: z.ZodError): string {
  return error.issues
    .map((issue) => `${issue.path.join(".") || "response"}: ${issue.message}`)
    .slice(0, 12)
    .join("; ");
}

function needsHumanReview(value: unknown): boolean {
  if (Array.isArray(value)) return value.some(needsHumanReview);
  if (typeof value !== "object" || value === null) return false;
  const candidate = value as Record<string, unknown>;
  if (typeof candidate.confidence === "number" && "value" in candidate) {
    return candidate.value === null || candidate.confidence < CONFIDENCE_REVIEW_THRESHOLD;
  }
  return Object.values(candidate).some(needsHumanReview);
}

function buildEnvelope(
  documentType: DocumentType,
  provider: VisionProvider,
  extraction: DocumentExtraction | null,
  unreadableReason: ExtractionEnvelopeType["unreadableReason"],
): ExtractionEnvelopeType {
  return ExtractionEnvelope.parse({
    extraction,
    unreadableReason: extraction ? unreadableReason : unreadableReason ?? "OTHER",
    modelId: provider.modelId,
    promptVersion: extractionPrompts[documentType].version,
    needsHumanReview: !extraction || unreadableReason !== null || needsHumanReview(extraction),
  });
}

export async function extractDocument(
  documentType: DocumentType,
  imageBytes: Uint8Array,
  provider: VisionProvider,
): Promise<ExtractionResult> {
  if (imageBytes.length === 0 || imageBytes.length > MAX_IMAGE_BYTES) {
    throw new RangeError("The document image must be between 1 byte and 10 MB.");
  }

  const prompt = extractionPrompts[documentType];
  const usage: AiUsage = {
    provider: provider.id,
    modelId: provider.modelId,
    inputTokens: 0,
    outputTokens: 0,
    costMicros: 0,
    durationMs: 0,
    attempts: 0,
    outcome: "INVALID_OUTPUT",
  };

  let retryInstruction: string | null = null;
  for (let attempt = 1; attempt <= 2; attempt += 1) {
    const response = await provider.generate({
      documentType,
      imageBytes,
      prompt: retryInstruction
        ? `${prompt.text}\n\nThe previous JSON did not validate. Correct these schema issues and return the complete JSON again: ${retryInstruction}`
        : prompt.text,
    });
    usage.attempts = attempt;
    usage.inputTokens += response.usage.inputTokens;
    usage.outputTokens += response.usage.outputTokens;
    usage.durationMs += response.usage.durationMs;

    let json: unknown;
    try {
      json = JSON.parse(response.content) as unknown;
    } catch {
      retryInstruction = "The response was not valid JSON.";
      continue;
    }

    const parsed = modelPayloadSchema.safeParse(json);
    if (!parsed.success) {
      retryInstruction = issueSummary(parsed.error);
      continue;
    }

    const extraction = parsed.data.extraction;
    if (extraction && extraction.documentType !== documentType) {
      retryInstruction = `extraction.documentType must be ${documentType}.`;
      continue;
    }
    if (extraction && !documentSchemas[documentType].safeParse(extraction).success) {
      retryInstruction = `extraction must match the ${documentType} schema.`;
      continue;
    }

    const envelope = buildEnvelope(
      documentType,
      provider,
      extraction,
      parsed.data.unreadableReason,
    );
    usage.outcome = extraction || parsed.data.unreadableReason ? "SUCCEEDED" : "INVALID_OUTPUT";
    return {
      envelope,
      sourceRegions: parsed.data.sourceRegions,
      usage,
    };
  }

  return {
    envelope: buildEnvelope(documentType, provider, null, "OTHER"),
    sourceRegions: {},
    usage,
  };
}
