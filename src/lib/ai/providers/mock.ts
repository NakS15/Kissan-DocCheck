import { getSyntheticFixture } from "../fixtures/syntheticDocuments.ts";
import type { GenerateInput, ModelOutput, VisionProvider } from "../types.ts";

const FIXTURE_BY_TYPE = {
  AADHAAR_MASKED: "aadhaar-01",
  BANK_PASSBOOK: "bank-01",
  LAND_RECORD_7_12: "land-01",
  PMFBY_POLICY_RECEIPT: "policy-01",
  SOWING_DECLARATION: "sowing-01",
} as const;

export class MockVisionProvider implements VisionProvider {
  readonly id = "mock";
  readonly modelId = "synthetic-fixture-provider.v1";

  async generate(input: GenerateInput): Promise<ModelOutput> {
    const fixture = getSyntheticFixture(input.documentType, FIXTURE_BY_TYPE[input.documentType]);
    return {
      content: JSON.stringify({
        extraction: fixture.extraction,
        unreadableReason: null,
        sourceRegions: fixture.sourceRegions,
      }),
      usage: { inputTokens: 0, outputTokens: 0, durationMs: 0 },
    };
  }
}
