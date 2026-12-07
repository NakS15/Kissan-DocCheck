import assert from "node:assert/strict";
import test from "node:test";
import { extractDocument } from "./extractDocument.ts";
import type { ModelOutput, VisionProvider } from "./types.ts";

function providerWith(responses: string[]): {
  provider: VisionProvider;
  prompts: string[];
} {
  const prompts: string[] = [];
  let index = 0;
  return {
    prompts,
    provider: {
      id: "test",
      modelId: "synthetic-model.v1",
      generate: async ({ prompt }): Promise<ModelOutput> => {
        prompts.push(prompt);
        const content = responses[index] ?? "{}";
        index += 1;
        return {
          content,
          usage: { inputTokens: 10, outputTokens: 5, durationMs: 12 },
        };
      },
    },
  };
}

const validBank = JSON.stringify({
  extraction: {
    documentType: "BANK_PASSBOOK",
    accountHolderName: { value: "नमुना शेतकरी अ", confidence: 0.9, sourceText: "नमुना शेतकरी अ" },
    accountNumberLast4: { value: "1234", confidence: 0.9, sourceText: "1234" },
    ifsc: { value: "TEST0123456", confidence: 0.9, sourceText: "TEST0123456" },
    bankName: { value: "Synthetic Bank", confidence: 0.9, sourceText: "Synthetic Bank" },
    branch: { value: "Sample Branch", confidence: 0.9, sourceText: "Sample Branch" },
  },
  unreadableReason: null,
  sourceRegions: { accountHolderName: { x: 0.1, y: 0.2, width: 0.5, height: 0.1 } },
});

test("validates the model payload and supplies trusted provider/prompt metadata", async () => {
  const { provider } = providerWith([validBank]);
  const result = await extractDocument("BANK_PASSBOOK", new Uint8Array([1, 2, 3]), provider);
  assert.equal(result.envelope.modelId, "synthetic-model.v1");
  assert.equal(result.envelope.promptVersion, "bank-passbook.v2");
  assert.equal(result.envelope.needsHumanReview, false);
  assert.equal(result.sourceRegions.accountHolderName?.x, 0.1);
  assert.equal(result.usage.outcome, "SUCCEEDED");
});

test("retries a schema-invalid response once and accepts a valid retry", async () => {
  const { provider, prompts } = providerWith(["not json", validBank]);
  const result = await extractDocument("BANK_PASSBOOK", new Uint8Array([1]), provider);
  assert.equal(result.usage.attempts, 2);
  assert.match(prompts[1] ?? "", /previous JSON did not validate/i);
  assert.equal(result.envelope.extraction?.documentType, "BANK_PASSBOOK");
});

test("returns OTHER after exactly one retry when both outputs fail validation", async () => {
  const { provider } = providerWith(["{}", "{}"]);
  const result = await extractDocument("BANK_PASSBOOK", new Uint8Array([1]), provider);
  assert.equal(result.usage.attempts, 2);
  assert.equal(result.usage.outcome, "INVALID_OUTPUT");
  assert.equal(result.envelope.extraction, null);
  assert.equal(result.envelope.unreadableReason, "OTHER");
  assert.equal(result.envelope.needsHumanReview, true);
});

test("rejects a full Aadhaar-like number and marks null or low-confidence fields for review", async () => {
  const { provider } = providerWith([
    JSON.stringify({
      extraction: {
        documentType: "AADHAAR_MASKED",
        name: { value: "Sample Farmer", confidence: 0.9, sourceText: "Sample Farmer" },
        nameLocalScript: { value: null, confidence: 0.1, sourceText: null },
        aadhaarLast4: { value: "123456789012", confidence: 0.9, sourceText: "123456789012" },
      },
      unreadableReason: null,
    }),
    "{}",
  ]);
  const result = await extractDocument("AADHAAR_MASKED", new Uint8Array([1]), provider);
  assert.equal(result.envelope.extraction, null);
  assert.equal(result.envelope.unreadableReason, "OTHER");
});

test("returns an unreadable result for a document type mismatch", async () => {
  const { provider } = providerWith([validBank, validBank]);
  const result = await extractDocument("PMFBY_POLICY_RECEIPT", new Uint8Array([1]), provider);
  assert.equal(result.envelope.extraction, null);
  assert.equal(result.envelope.unreadableReason, "OTHER");
});
