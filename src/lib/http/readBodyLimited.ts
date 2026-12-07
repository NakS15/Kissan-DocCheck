export class PayloadTooLargeError extends Error {
  constructor() {
    super("The request body exceeds the allowed size.");
    this.name = "PayloadTooLargeError";
  }
}

export async function readBodyLimited(
  request: Request,
  maximumBytes: number,
): Promise<Uint8Array<ArrayBuffer>> {
  const reader = request.body?.getReader();
  if (!reader) return new Uint8Array();

  const chunks: Uint8Array[] = [];
  let totalBytes = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    totalBytes += value.byteLength;
    if (totalBytes > maximumBytes) {
      await reader.cancel();
      throw new PayloadTooLargeError();
    }
    chunks.push(value);
  }

  const body = new Uint8Array(new ArrayBuffer(totalBytes));
  let offset = 0;
  for (const chunk of chunks) {
    body.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return body;
}

export async function readFormDataLimited(request: Request, maximumBytes: number): Promise<FormData> {
  const body = await readBodyLimited(request, maximumBytes);
  const boundedRequest = new Request(request.url, {
    method: request.method,
    headers: request.headers,
    body: new Blob([body.buffer]),
  });
  return boundedRequest.formData();
}
