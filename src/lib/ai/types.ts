import type { DocumentType } from "../schemas/documents.ts";

export type SourceRegion = {
  x: number;
  y: number;
  width: number;
  height: number;
};

export type ModelUsage = {
  inputTokens: number;
  outputTokens: number;
  durationMs: number;
};

export type ModelOutput = {
  content: string;
  usage: ModelUsage;
};

export type GenerateInput = {
  documentType: DocumentType;
  imageBytes: Uint8Array;
  prompt: string;
};

export interface VisionProvider {
  readonly id: string;
  readonly modelId: string;
  generate(input: GenerateInput): Promise<ModelOutput>;
}

export type AiUsage = {
  provider: string;
  modelId: string;
  inputTokens: number;
  outputTokens: number;
  costMicros: number;
  durationMs: number;
  attempts: number;
  outcome: "SUCCEEDED" | "INVALID_OUTPUT";
};
