import { test, expect } from "playwright/test";
import { createCase, deleteCase, signIn, uploadSyntheticDocuments } from "./helpers";

test("manual-only mode confirms a document and runs deterministic checks without AI", async ({ page }) => {
  test.skip(process.env.DOCHECK_AI_PROVIDER !== "manual", "Run against a manual-only server.");
  await signIn(page);
  const caseId = await createCase(page);
  try {
    const [document] = await uploadSyntheticDocuments(page, caseId, ["BANK_PASSBOOK"]);
    await page.reload();
    const card = page.locator(`#review-${document!.id}`);
    await expect(card.getByRole("button", { name: "Suggest fields from image" })).toHaveCount(0);
    expect((await page.request.post(`/api/documents/${document!.id}/extract`, {
      headers: { origin: new URL(page.url()).origin },
    })).status()).toBe(503);
    await card.getByRole("button", { name: "Enter fields manually" }).click();
    await card.getByLabel("Account holder name", { exact: true }).fill("Test Farmer Alpha");
    await card.getByLabel("Last 4 account digits", { exact: true }).fill("6789");
    await card.getByLabel("IFSC", { exact: true }).fill("TEST0000001");
    await card.getByLabel("Bank name", { exact: true }).fill("Synthetic Bank");
    await card.getByLabel("Branch", { exact: true }).fill("Synthetic Branch");
    await card.getByRole("button", { name: "Confirm these fields" }).click();
    await expect(card.locator('p[role="status"]')).toContainText("Fields confirmed.");
    await page.getByRole("button", { name: "Run consistency checks" }).click();
    await expect(page.getByTestId("check-results")).toBeVisible();
    await page.reload();
    await expect(page.locator(`#review-${document!.id}`).getByLabel("Account holder name", { exact: true }))
      .toHaveValue("Test Farmer Alpha");
    await expect(page.getByTestId("check-results")).toBeVisible();
  } finally {
    await deleteCase(page, caseId);
  }
});
