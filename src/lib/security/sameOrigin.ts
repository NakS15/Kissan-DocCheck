export class RequestOriginError extends Error {
  constructor() {
    super("The request origin is not allowed.");
    this.name = "RequestOriginError";
  }
}

export function assertSameOrigin(request: Request): void {
  const origin = request.headers.get("origin");
  const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host");
  const forwardedProtocol = request.headers.get("x-forwarded-proto")?.split(",")[0]?.trim();

  if (!origin || !host) throw new RequestOriginError();

  let originUrl: URL;
  let expectedProtocol: string;
  try {
    originUrl = new URL(origin);
    expectedProtocol = forwardedProtocol ?? new URL(request.url).protocol.slice(0, -1);
  } catch {
    throw new RequestOriginError();
  }

  if (
    originUrl.host !== host ||
    originUrl.protocol !== `${expectedProtocol}:` ||
    !["http:", "https:"].includes(originUrl.protocol)
  ) {
    throw new RequestOriginError();
  }
}
