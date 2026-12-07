import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { deleteEncryptedFile, readEncryptedFile, storeEncryptedFile } from "./encryptedLocalStorage.ts";
import { assertNoFullAadhaar } from "../security/aadhaarGuard.ts";

test("encrypted storage round-trips the file without writing plaintext", async () => {
  const directory = await mkdtemp(join(tmpdir(), "doccheck-encrypted-"));
  const originalDirectory = process.env.FILE_STORAGE_DIR;
  const originalKey = process.env.FILE_ENCRYPTION_KEY;
  process.env.FILE_STORAGE_DIR = directory;
  process.env.FILE_ENCRYPTION_KEY = "3b".repeat(32);

  try {
    const source = Buffer.from("private document bytes");
    const key = await storeEncryptedFile(source);
    assertNoFullAadhaar(key);
    const stored = await readFile(join(directory, key));

    assert.equal(stored.includes(source), false);
    assert.deepEqual(await readEncryptedFile(key), source);
    await deleteEncryptedFile(key);
    await assert.rejects(() => readFile(join(directory, key)), { code: "ENOENT" });
  } finally {
    if (originalDirectory === undefined) delete process.env.FILE_STORAGE_DIR;
    else process.env.FILE_STORAGE_DIR = originalDirectory;
    if (originalKey === undefined) delete process.env.FILE_ENCRYPTION_KEY;
    else process.env.FILE_ENCRYPTION_KEY = originalKey;
    await rm(directory, { recursive: true, force: true });
  }
});

test("encrypted storage rejects malformed storage keys", async () => {
  const originalKey = process.env.FILE_ENCRYPTION_KEY;
  process.env.FILE_ENCRYPTION_KEY = "3b".repeat(32);
  try {
    await assert.rejects(() => readEncryptedFile("../outside.enc"), /Invalid encrypted storage key/);
  } finally {
    if (originalKey === undefined) delete process.env.FILE_ENCRYPTION_KEY;
    else process.env.FILE_ENCRYPTION_KEY = originalKey;
  }
});

async function withCloudStorage(run: () => Promise<void>) {
  const configured = {
    FILE_STORAGE_PROVIDER: "supabase",
    SUPABASE_URL: "https://synthetic-project.supabase.co",
    SUPABASE_SERVICE_ROLE_KEY: "synthetic-test-secret",
    SUPABASE_STORAGE_BUCKET: "doccheck-demo",
    FILE_ENCRYPTION_KEY: "3b".repeat(32),
  };
  const previous = Object.fromEntries(Object.keys(configured).map((key) => [key, process.env[key]]));
  Object.assign(process.env, configured);
  try {
    await run();
  } finally {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
}

test("cloud storage uploads only encrypted bytes and authenticates private reads and deletion", async (context) => {
  await withCloudStorage(async () => {
    let encrypted: Buffer | undefined;
    let deleted = false;
    context.mock.method(globalThis, "fetch", async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input);
      const headers = new Headers(init?.headers);
      assert.equal(headers.get("authorization"), "Bearer synthetic-test-secret");
      assert.equal(init?.redirect, "error");
      assert.equal(init?.cache, "no-store");
      if (url.includes("/bucket/")) return Response.json({ public: false });
      if (init?.method === "POST") {
        assert.ok(init.body instanceof Uint8Array);
        encrypted = Buffer.from(init.body);
        assert.equal(headers.get("x-upsert"), "false");
        return Response.json({ Key: "stored" });
      }
      if (init?.method === "DELETE") {
        assert.match(String(init.body), /"prefixes":\["[a-f0-9x]+\.enc"\]/);
        deleted = true;
        return Response.json([]);
      }
      assert.ok(url.includes("/object/authenticated/"));
      assert.ok(encrypted);
      return new Response(new Uint8Array(encrypted));
    });
    const source = Buffer.from("fictional private image");
    const key = await storeEncryptedFile(source);
    assert.ok(encrypted);
    assert.equal(encrypted.includes(source), false);
    assert.deepEqual(await readEncryptedFile(key), source);
    await deleteEncryptedFile(key);
    assert.equal(deleted, true);
  });
});

test("cloud storage refuses public buckets before transferring document bytes", async (context) => {
  await withCloudStorage(async () => {
    let calls = 0;
    context.mock.method(globalThis, "fetch", async () => {
      calls++;
      return Response.json({ public: true });
    });
    await assert.rejects(() => storeEncryptedFile(Buffer.from("fictional image")), /must be private/);
    assert.equal(calls, 1);
  });
});

test("cloud storage reports deletion failures instead of pretending deletion succeeded", async (context) => {
  await withCloudStorage(async () => {
    context.mock.method(globalThis, "fetch", async (input: string | URL | Request) => {
      return String(input).includes("/bucket/")
        ? Response.json({ public: false })
        : new Response(null, { status: 503 });
    });
    await assert.rejects(() => deleteEncryptedFile("11111111x11111111x11111111x11111111.enc"), /HTTP 503/);
  });
});
