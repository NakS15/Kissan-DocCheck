import { test } from "node:test";
import assert from "node:assert/strict";
import { AadhaarLeakError, assertNoFullAadhaar } from "./aadhaarGuard.ts";

test("accepts masked Aadhaar and ordinary text", () => {
  assert.doesNotThrow(() => assertNoFullAadhaar({ aadhaarLast4: "1234", note: "verified" }));
});

test("rejects a contiguous full Aadhaar-like number anywhere in nested stored values", () => {
  assert.throws(
    () => assertNoFullAadhaar({ fields: [{ value: "Aadhaar 123456789012" }] }),
    AadhaarLeakError,
  );
});

test("rejects a full Aadhaar-like number separated by spaces or hyphens", () => {
  assert.throws(() => assertNoFullAadhaar("1 2 3 4 5 6 7 8 9 0 1 2"), AadhaarLeakError);
  assert.throws(() => assertNoFullAadhaar("1234-5678-9012"), AadhaarLeakError);
});

test("does not mistake an 11-digit number for a full Aadhaar number", () => {
  assert.doesNotThrow(() => assertNoFullAadhaar("12345678901"));
});
