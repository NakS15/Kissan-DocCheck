import { test } from "node:test";
import assert from "node:assert/strict";
import { decryptQueuedImage, encryptQueuedImage } from "./uploadQueue.ts";

test("offline upload blobs are encrypted and can be restored for retry", async () => {
  const source = new Blob(["masked image bytes"], { type: "image/jpeg" });
  const encrypted = await encryptQueuedImage(source);

  assert.equal(Buffer.from(encrypted.encryptedImage).includes(Buffer.from("masked image bytes")), false);
  const restored = await decryptQueuedImage({
    id: "queue-id",
    caseId: "case-id",
    documentType: "AADHAAR_MASKED",
    queuedAt: new Date().toISOString(),
    ...encrypted,
  });
  assert.deepEqual(await restored.arrayBuffer(), await source.arrayBuffer());
});
