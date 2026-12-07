export class AiProviderError extends Error {
  readonly status = 502;

  constructor(message: string) {
    super(message);
    this.name = "AiProviderError";
  }
}
