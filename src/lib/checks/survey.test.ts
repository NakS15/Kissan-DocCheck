import assert from "node:assert/strict";
import test from "node:test";
import { normalizeSurveyNumber } from "./survey.ts";

test("normalizes whitespace, case, and labels in survey numbers", () => {
  assert.equal(normalizeSurveyNumber("123 / 1 A"), "123/1A");
  assert.equal(normalizeSurveyNumber("Gat No. 45"), "45");
  assert.equal(normalizeSurveyNumber("गट क्र. ४५"), "45");
});

test("returns null for missing or label-only survey numbers", () => {
  assert.equal(normalizeSurveyNumber(""), null);
  assert.equal(normalizeSurveyNumber("Survey No."), null);
});
