import { rm } from "node:fs/promises";
import { basename, dirname } from "node:path";
import { tmpdir } from "node:os";

export default async function globalTeardown() {
  const storageDir = process.env.DOCHECK_E2E_STORAGE_DIR;
  if (
    storageDir &&
    dirname(storageDir) === tmpdir() &&
    basename(storageDir).startsWith("doccheck-e2e-")
  ) {
    await rm(storageDir, { recursive: true, force: true });
  }
}
