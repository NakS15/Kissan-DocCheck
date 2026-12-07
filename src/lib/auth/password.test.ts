import { test } from "node:test";
import assert from "node:assert/strict";
import { hashPassword, verifyPassword } from "./password.ts";

test("password hashes verify without storing plaintext", async () => {
  const password = "test-passphrase-not-for-production";
  const hash = await hashPassword(password);

  assert.notEqual(hash, password);
  assert.equal(await verifyPassword(password, hash), true);
  assert.equal(await verifyPassword("another-passphrase-not-for-prod", hash), false);
});

test("password hashing rejects weak passwords", async () => {
  await assert.rejects(() => hashPassword("too-short"));
});
