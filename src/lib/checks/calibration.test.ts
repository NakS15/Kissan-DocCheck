import assert from "node:assert/strict";
import test from "node:test";
import { recordCalibrationOutcomes } from "./calibration.ts";
import type { CheckResult } from "../schemas/documents.ts";

const checks: CheckResult[] = [{
  checkId: "NAME_ACROSS_DOCUMENTS",
  severity: "HIGH",
  messageKey: "result.name.review",
  params: { farmerName: "must-not-be-recorded" },
  hints: ["get_correction_at_source"],
  sources: ["document-id:farmerName"],
}];

test("does not write calibration outcomes without opt-in", async () => {
  let called = false;
  await recordCalibrationOutcomes(checks, false, {
    createMany: async () => {
      called = true;
    },
  });
  assert.equal(called, false);
});

test("stores only the anonymous check identifier, severity, and verdict after opt-in", async () => {
  let written: unknown;
  await recordCalibrationOutcomes(checks, true, {
    createMany: async ({ data }) => {
      written = data;
    },
  });
  assert.deepEqual(written, [{
    checkId: "NAME_ACROSS_DOCUMENTS",
    severity: "HIGH",
    verdict: "FAIL",
  }]);
});
