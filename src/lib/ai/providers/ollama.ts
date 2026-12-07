import { z } from "zod";
import { AiProviderError } from "../providerError.ts";
import type { GenerateInput, ModelOutput, VisionProvider } from "../types.ts";

const ollamaResponseSchema = z.object({
  model: z.string().optional(),
  message: z.object({ content: z.string() }),
  prompt_eval_count: z.number().int().nonnegative().optional(),
  eval_count: z.number().int().nonnegative().optional(),
  total_duration: z.number().int().nonnegative().optional(),
});

const DEFAULT_MODEL = "qwen3-vl:4b-instruct";
const DEFAULT_TIMEOUT_MS = 60_000;

function timeoutMs(): number {
  const configured = process.env.DOCHECK_AI_TIMEOUT_MS;
  if (!configured) return DEFAULT_TIMEOUT_MS;
  const parsed = Number(configured);
  if (!Number.isInteger(parsed) || parsed < 5_000 || parsed > 180_000) {
    throw new Error("DOCHECK_AI_TIMEOUT_MS must be an integer between 5000 and 180000.");
  }
  return parsed;
}

function ollamaEndpoint(): URL {
  const raw = process.env.DOCHECK_OLLAMA_BASE_URL ?? "http://127.0.0.1:11434";
  let endpoint: URL;
  try {
    endpoint = new URL(raw);
  } catch {
    throw new Error("DOCHECK_OLLAMA_BASE_URL must be an absolute URL.");
  }
  if (endpoint.username || endpoint.password || endpoint.search || endpoint.hash) {
    throw new Error("DOCHECK_OLLAMA_BASE_URL must not contain credentials, query parameters, or a fragment.");
  }

  const isLoopback =
    endpoint.hostname === "localhost" ||
    endpoint.hostname === "127.0.0.1" ||
    endpoint.hostname === "[::1]" ||
    endpoint.hostname === "::1";
  if (isLoopback) {
    if (endpoint.protocol !== "http:" && endpoint.protocol !== "https:") {
      throw new Error("The local Ollama endpoint must use HTTP or HTTPS.");
    }
  } else if (process.env.DOCHECK_AI_ALLOW_REMOTE !== "true" || endpoint.protocol !== "https:") {
    throw new Error("Remote Ollama endpoints require HTTPS and DOCHECK_AI_ALLOW_REMOTE=true.");
  }
  endpoint.pathname = `${endpoint.pathname.replace(/\/+$/, "")}/api/chat`;
  return endpoint;
}

export class OllamaVisionProvider implements VisionProvider {
  readonly id = "ollama";
  readonly modelId: string;

  constructor(modelId = process.env.DOCHECK_OLLAMA_MODEL ?? DEFAULT_MODEL) {
    if (!modelId.trim()) throw new Error("DOCHECK_OLLAMA_MODEL must not be empty.");
    this.modelId = modelId;
  }

  async generate(input: GenerateInput): Promise<ModelOutput> {
    const startedAt = performance.now();
    const endpoint = ollamaEndpoint();
    const imageBase64 = Buffer.from(input.imageBytes).toString("base64");
    let response: Response;
    try {
      response = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: AbortSignal.timeout(timeoutMs()),
        body: JSON.stringify({
          model: this.modelId,
          messages: [{
            role: "user",
            content: input.prompt,
            images: [imageBase64],
          }],
          stream: false,
          format: "json",
          options: { temperature: 0 },
        }),
      });
    } catch (error) {
      if (error instanceof Error && error.name === "TimeoutError") {
        throw new AiProviderError("Local extraction timed out. Try again or enter the fields manually.");
      }
      throw new AiProviderError("Could not reach the configured local Ollama service. Check that it is running.");
    }

    if (!response.ok) {
      if (response.status === 404) {
        throw new AiProviderError("The configured Ollama model is not installed. Pull the model or enter fields manually.");
      }
      throw new AiProviderError(`Local Ollama returned HTTP ${response.status}.`);
    }

    let body: unknown;
    try {
      body = await response.json();
    } catch {
      throw new AiProviderError("Local Ollama returned an unreadable response.");
    }
    const parsed = ollamaResponseSchema.safeParse(body);
    if (!parsed.success) throw new AiProviderError("Local Ollama returned an invalid response.");

    return {
      content: parsed.data.message.content,
      usage: {
        inputTokens: parsed.data.prompt_eval_count ?? 0,
        outputTokens: parsed.data.eval_count ?? 0,
        durationMs: Math.max(0, Math.round(performance.now() - startedAt)),
      },
    };
  }
}

export function createOllamaProvider(): OllamaVisionProvider {
  return new OllamaVisionProvider();
}
