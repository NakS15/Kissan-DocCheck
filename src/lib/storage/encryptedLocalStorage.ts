import { createCipheriv, createDecipheriv, randomBytes, randomUUID } from "node:crypto";
import { mkdir, readFile, unlink, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { downloadPrivateFile, removePrivateFile, uploadPrivateFile } from "./supabaseStorage.ts";

const MAGIC = Buffer.from("DCHK");
const IV_LENGTH = 12;
const TAG_LENGTH = 16;
const STORAGE_KEY_PATTERN = /^[0-9a-f]{8}x[0-9a-f]{8}x[0-9a-f]{8}x[0-9a-f]{8}\.enc$/i;

function encryptionKey(): Buffer {
  const configured = process.env.FILE_ENCRYPTION_KEY ?? "";
  if (!/^[\da-f]{64}$/i.test(configured)) {
    throw new Error("FILE_ENCRYPTION_KEY must be configured as 64 hexadecimal characters.");
  }
  return Buffer.from(configured, "hex");
}

function storageDirectory(): string {
  return resolve(/*turbopackIgnore: true*/ process.env.FILE_STORAGE_DIR ?? "./private-uploads");
}

function storagePath(key: string): string {
  if (!STORAGE_KEY_PATTERN.test(key)) throw new Error("Invalid encrypted storage key.");
  return resolve(storageDirectory(), key);
}

function usesSupabase(): boolean {
  const provider = process.env.FILE_STORAGE_PROVIDER ?? "local";
  if (provider !== "local" && provider !== "supabase") throw new Error("Unsupported file storage provider.");
  return provider === "supabase";
}

export async function storeEncryptedFile(data: Uint8Array): Promise<string> {
  const rawId = randomUUID().replaceAll("-", "");
  const key = `${rawId.slice(0, 8)}x${rawId.slice(8, 16)}x${rawId.slice(16, 24)}x${rawId.slice(24)}.enc`;
  const iv = randomBytes(IV_LENGTH);
  const cipher = createCipheriv("aes-256-gcm", encryptionKey(), iv);
  const ciphertext = Buffer.concat([cipher.update(data), cipher.final()]);
  const stored = Buffer.concat([MAGIC, iv, cipher.getAuthTag(), ciphertext]);

  if (usesSupabase()) {
    await uploadPrivateFile(key, stored);
  } else {
    await mkdir(storageDirectory(), { recursive: true, mode: 0o700 });
    await writeFile(storagePath(key), stored, { mode: 0o600, flag: "wx" });
  }
  return key;
}

export async function readEncryptedFile(key: string): Promise<Buffer> {
  const path = storagePath(key);
  const stored = usesSupabase()
    ? await downloadPrivateFile(key)
    : await readFile(/*turbopackIgnore: true*/ path);
  if (stored.length < MAGIC.length + IV_LENGTH + TAG_LENGTH || !stored.subarray(0, 4).equals(MAGIC)) {
    throw new Error("Encrypted document has an invalid format.");
  }

  const ivStart = MAGIC.length;
  const tagStart = ivStart + IV_LENGTH;
  const ciphertextStart = tagStart + TAG_LENGTH;
  const decipher = createDecipheriv("aes-256-gcm", encryptionKey(), stored.subarray(ivStart, tagStart));
  decipher.setAuthTag(stored.subarray(tagStart, ciphertextStart));
  return Buffer.concat([decipher.update(stored.subarray(ciphertextStart)), decipher.final()]);
}

export async function deleteEncryptedFile(key: string): Promise<void> {
  const path = storagePath(key);
  if (usesSupabase()) {
    await removePrivateFile(key);
    return;
  }
  try {
    await unlink(path);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }
}
