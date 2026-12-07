function configuration() {
  const configuredUrl = process.env.SUPABASE_URL;
  const secret = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const bucket = process.env.SUPABASE_STORAGE_BUCKET;
  if (!configuredUrl || !secret || !bucket) {
    throw new Error("Supabase storage requires SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, and SUPABASE_STORAGE_BUCKET.");
  }
  const url = new URL(configuredUrl);
  if (url.protocol !== "https:" || !/^[a-z0-9-]+\.supabase\.co$/.test(url.hostname) ||
      url.username || url.password || url.pathname !== "/" || url.search || url.hash || url.port ||
      !/^[a-z0-9_-]+$/.test(bucket)) {
    throw new Error("Supabase storage requires a hosted HTTPS project URL and a valid bucket name.");
  }
  return { url, secret, bucket };
}

async function request(path: string, options: RequestInit = {}) {
  const { url, secret } = configuration();
  const response = await fetch(new URL(`/storage/v1/${path}`, url), {
    ...options,
    headers: {
      apikey: secret,
      Authorization: `Bearer ${secret}`,
      ...options.headers,
    },
    redirect: "error",
    cache: "no-store",
    signal: AbortSignal.timeout(20_000),
  });
  if (!response.ok) {
    throw new Error(`Private storage request failed (HTTP ${response.status}).`);
  }
  return response;
}

async function privateBucket() {
  const { bucket } = configuration();
  const metadata: unknown = await (await request(`bucket/${bucket}`)).json();
  if (typeof metadata !== "object" || metadata === null ||
      !("public" in metadata) || metadata.public !== false) {
    throw new Error("The document storage bucket must be private.");
  }
  return bucket;
}

export async function uploadPrivateFile(key: string, encryptedBytes: Buffer) {
  const bucket = await privateBucket();
  await request(`object/${bucket}/${key}`, {
    method: "POST",
    headers: { "Content-Type": "application/octet-stream", "x-upsert": "false" },
    body: new Uint8Array(encryptedBytes),
  });
}

export async function downloadPrivateFile(key: string): Promise<Buffer> {
  const bucket = await privateBucket();
  const response = await request(`object/authenticated/${bucket}/${key}`);
  return Buffer.from(await response.arrayBuffer());
}

export async function removePrivateFile(key: string) {
  const bucket = await privateBucket();
  await request(`object/${bucket}`, {
    method: "DELETE",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ prefixes: [key] }),
  });
}
