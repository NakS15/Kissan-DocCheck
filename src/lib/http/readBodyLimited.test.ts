import { test } from "node:test";
import assert from "node:assert/strict";
import { PayloadTooLargeError, readBodyLimited, readFormDataLimited } from "./readBodyLimited.ts";

test("reads a bounded request body", async () => {
  const request = new Request("https://doccheck.example/api", { method: "POST", body: "small" });
  assert.equal(new TextDecoder().decode(await readBodyLimited(request, 8)), "small");
});

test("rejects a request as soon as its body exceeds the limit", async () => {
  const request = new Request("https://doccheck.example/api", { method: "POST", body: "too large" });
  await assert.rejects(() => readBodyLimited(request, 4), PayloadTooLargeError);
});

test("parses multipart form data after enforcing the request limit", async () => {
  const form = new FormData();
  form.append("type", "BANK_PASSBOOK");
  const request = new Request("https://doccheck.example/api", { method: "POST", body: form });
  const parsed = await readFormDataLimited(request, 4096);
  assert.equal(parsed.get("type"), "BANK_PASSBOOK");
});
