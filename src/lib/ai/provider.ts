import { MockVisionProvider } from "./providers/mock.ts";
import { createOllamaProvider } from "./providers/ollama.ts";
import type { VisionProvider } from "./types.ts";

export function createVisionProvider(): VisionProvider {
  const provider = process.env.DOCHECK_AI_PROVIDER ?? "ollama";
  if (provider === "ollama") return createOllamaProvider();
  if (provider === "mock") {
    if (process.env.NODE_ENV === "production") {
      throw new Error("The mock AI provider is disabled in production.");
    }
    return new MockVisionProvider();
  }
  throw new Error(`Unsupported DOCHECK_AI_PROVIDER: ${provider}`);
}
