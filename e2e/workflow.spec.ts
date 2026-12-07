import { test, expect } from "playwright/test";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import pg from "pg";
import {
  createCase,
  deleteCase,
  extractAndConfirm,
  signIn,
  uploadSyntheticDocuments,
} from "./helpers";

test.setTimeout(120_000);

test("checks the negative synthetic case, limits concurrent extraction, and prints one page", async ({ page }) => {
  await signIn(page);
  const caseId = await createCase(page);
  try {
    const documents = await uploadSyntheticDocuments(page, caseId, [
      "AADHAAR_MASKED",
      "BANK_PASSBOOK",
      "LAND_RECORD_7_12",
      "PMFBY_POLICY_RECEIPT",
      "SOWING_DECLARATION",
    ]);
    await page.reload();
    const first = documents[0]!;
    const second = documents[1]!;
    let releaseExtraction = () => {};
    let signalStarted = () => {};
    const started = new Promise<void>((resolve) => { signalStarted = resolve; });
    const gate = new Promise<void>((resolve) => { releaseExtraction = resolve; });
    const extractionRoute = `**/api/documents/${first.id}/extract`;
    await page.route(extractionRoute, async (route) => {
      signalStarted();
      await gate;
      await route.continue();
    });
    try {
      await page.locator(`#review-${first.id}`).getByRole("button", { name: "Suggest fields from image" }).click();
      await started;
      await expect(page.getByText("Extracting one document at a time. Please wait before starting another.")).toBeVisible();
      await expect(page.locator(`#review-${second.id}`).getByRole("button", { name: "Suggest fields from image" }))
        .toBeDisabled();
    } finally {
      releaseExtraction();
    }
    const firstCard = page.locator(`#review-${first.id}`);
    await expect(firstCard.getByRole("button", { name: "Confirm these fields" })).toBeEnabled();
    await firstCard.getByRole("button", { name: "Confirm these fields" }).click();
    await expect(firstCard.locator('p[role="status"]')).toContainText("Fields confirmed.");
    await page.unroute(extractionRoute);
    await extractAndConfirm(page, documents.slice(1));

    await page.getByRole("button", { name: "Run consistency checks" }).click();
    const results = page.getByTestId("check-results");
    const mismatch = results.locator(".result-card.severity-high").filter({
      hasText: "The names differ across documents. Verify the correct spelling and supporting records.",
    });
    await expect(mismatch).toHaveCount(1);
    await expect(mismatch).toContainText("Ask the issuing office or bank how to correct the source record.");
    await mismatch.getByRole("button", { name: "Show related source fields" }).click();
    await expect(page.locator(".highlighted-field")).toHaveCount(5);
    await expect(results.getByRole("button", { name: "Print / save as PDF" })).toBeVisible();
    await expect(results.getByRole("link", { name: "Share via WhatsApp" }))
      .toHaveAttribute("href", /https:\/\/wa\.me\/\?text=/);

    await page.emulateMedia({ media: "print" });
    await expect(page.locator(".printable-result h1")).toHaveText("DocCheck document check summary");
    const pdf = await page.pdf({ format: "A4" });
    expect(pdf.toString("latin1").match(/\/Type\s*\/Page\b/g)).toHaveLength(1);
    await page.emulateMedia({ media: "screen" });

    await page.reload();
    await expect(page.getByTestId("check-results")).toContainText(
      "The names differ across documents. Verify the correct spelling and supporting records.",
    );

    const db = new pg.Client({ connectionString: process.env.DATABASE_URL });
    try {
      await db.connect();
      await db.query('UPDATE uploaded_documents SET "purgeAfter" = NOW() - INTERVAL \'1 second\' WHERE id = $1', [first.id]);
      const { stdout } = await promisify(execFile)(process.execPath, [
        "--experimental-strip-types", "scripts/purge-expired-documents.ts",
      ], {
        env: { ...process.env, FILE_STORAGE_DIR: process.env.DOCHECK_E2E_STORAGE_DIR },
      });
      expect(stdout).toContain("Purged 1 expired document(s).");
      const remaining = await db.query('SELECT id FROM uploaded_documents WHERE "caseId" = $1', [caseId]);
      expect(remaining.rows).toHaveLength(4);
      const extraction = await db.query('SELECT id FROM extraction_records WHERE "documentId" = $1', [first.id]);
      expect(extraction.rows).toHaveLength(0);
      const history = await db.query('SELECT id FROM check_runs WHERE "caseId" = $1', [caseId]);
      expect(history.rows).toHaveLength(1);
      await page.reload();
      await expect(page.getByTestId("check-results")).toHaveCount(0);
    } finally {
      await db.end();
    }
  } finally {
    await deleteCase(page, caseId);
  }
});

test("checks the positive synthetic case after reviewing all five documents", async ({ page }) => {
  await signIn(page);
  const caseId = await createCase(page);
  try {
    const documents = await uploadSyntheticDocuments(page, caseId, [
      "AADHAAR_MASKED",
      "BANK_PASSBOOK",
      "LAND_RECORD_7_12",
      "PMFBY_POLICY_RECEIPT",
      "SOWING_DECLARATION",
    ], "./fixtures-synthetic-policy-positive.svg");
    await page.reload();
    for (const document of documents) {
      const card = page.locator(`#review-${document.id}`);
      await card.getByRole("button", { name: "Suggest fields from image" }).click();
      await expect(card.getByRole("button", { name: "Confirm these fields" })).toBeEnabled();
      if (document.type === "PMFBY_POLICY_RECEIPT") {
        await card.getByLabel("Farmer name", { exact: true }).fill("Test Farmer Alpha");
      }
      await card.getByRole("button", { name: "Confirm these fields" }).click();
      await expect(card.locator('p[role="status"]')).toContainText("Fields confirmed.");
    }
    await page.getByRole("button", { name: "Run consistency checks" }).click();
    const results = page.getByTestId("check-results");
    await expect(results.locator(".result-card.severity-ok")).toHaveCount(6);
    await expect(results.locator(".result-card.severity-warn")).toHaveCount(1);
    await expect(results.locator(".result-card.severity-high")).toHaveCount(0);
    await page.reload();
    await expect(page.getByTestId("check-results").locator(".result-card.severity-ok")).toHaveCount(6);
  } finally {
    await deleteCase(page, caseId);
  }
});
