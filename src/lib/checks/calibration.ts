import type { CheckResult } from "../schemas/documents.ts";

type CalibrationOutcome = {
  checkId: CheckResult["checkId"];
  severity: CheckResult["severity"];
  verdict: "PASS" | "WARN" | "FAIL";
};

type CalibrationWriter = {
  createMany: (args: { data: CalibrationOutcome[] }) => Promise<unknown>;
};

function toOutcome(check: CheckResult): CalibrationOutcome {
  return {
    checkId: check.checkId,
    severity: check.severity,
    verdict: check.severity === "OK" ? "PASS" : check.severity === "WARN" ? "WARN" : "FAIL",
  };
}

export async function recordCalibrationOutcomes(
  checks: CheckResult[],
  optedIn: boolean,
  writer: CalibrationWriter,
): Promise<void> {
  if (!optedIn || checks.length === 0) return;
  await writer.createMany({ data: checks.map(toOutcome) });
}
