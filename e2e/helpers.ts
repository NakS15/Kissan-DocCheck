import { readFile } from "node:fs/promises";
import { expect } from "playwright/test";
import type { Page } from "playwright/test";

type UploadedDocument = {
  type: string;
  id: string;
};

const syntheticDocumentFixtures: Record<string, string> = {
  AADHAAR_MASKED: "./fixtures-synthetic-aadhaar.svg",
  BANK_PASSBOOK: "./fixtures-synthetic-bank.svg",
  LAND_RECORD_7_12: "./fixtures-synthetic-land-record.svg",
  PMFBY_POLICY_RECEIPT: "./fixtures-synthetic-policy.svg",
  SOWING_DECLARATION: "./fixtures-synthetic-sowing.svg",
};

export async function signIn(page: Page): Promise<void> {
  const email = process.env.DOCHECK_E2E_EMAIL;
  const password = process.env.DOCHECK_E2E_PASSWORD;
  if (!email || !password) throw new Error("Set DOCHECK_E2E_EMAIL and DOCHECK_E2E_PASSWORD for authenticated E2E flows.");

  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  const submit = page.getByRole("button", { name: "Sign in" });
  await expect(submit).toBeEnabled();
  await submit.click();
  await expect(page).toHaveURL(/\/$/);
}

export async function createCase(page: Page): Promise<string> {
  const suffix = crypto.randomUUID().slice(0, 8);
  await page.goto("/cases/new");
  await page.getByLabel("Farmer name").fill(`Synthetic E2E Farmer ${suffix}`);
  await page.getByLabel("Village").fill(`Synthetic E2E Village ${suffix}`);
  await page.getByLabel("Season year").fill(String(new Date().getFullYear()));
  await page.getByLabel(/farmer agrees/i).check();
  await page.getByRole("button", { name: "Create case" }).click();
  await page.waitForURL(/\/cases\/(?!new$)[^/]+$/);
  const match = /\/cases\/([^/]+)$/.exec(new URL(page.url()).pathname);
  if (!match?.[1]) throw new Error("Case creation did not navigate to a case page.");
  return match[1];
}

export async function uploadSyntheticDocuments(
  page: Page,
  caseId: string,
  types: string[],
  policyFixture = "./fixtures-synthetic-policy.svg",
): Promise<UploadedDocument[]> {
  const documents = await Promise.all(types.map(async (type) => {
    const fixturePath = type === "PMFBY_POLICY_RECEIPT" ? policyFixture : syntheticDocumentFixtures[type];
    if (!fixturePath) throw new Error(`No synthetic document image exists for ${type}.`);
    return { type, svg: await readFile(new URL(fixturePath, import.meta.url), "utf8") };
  }));

  const uploaded = await page.evaluate(async ({ currentCaseId, documentTypes }) => {
    const results: { type: string; status: number; id?: string; error?: string }[] = [];
    for (const { type, svg } of documentTypes) {
      const canvas = document.createElement("canvas");
      const svgUrl = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml" }));
      const image = new Image();
      try {
        image.src = svgUrl;
        await image.decode();
      } finally {
        URL.revokeObjectURL(svgUrl);
      }
      canvas.width = image.naturalWidth;
      canvas.height = image.naturalHeight;
      const context = canvas.getContext("2d");
      if (!context) throw new Error("Canvas is unavailable for synthetic JPEG generation.");
      context.drawImage(image, 0, 0);
      const blob = await new Promise<Blob>((resolve, reject) => {
        canvas.toBlob(
          (value) => value ? resolve(value) : reject(new Error("JPEG fixture creation failed.")),
          "image/jpeg",
          0.94,
        );
      });
      const form = new FormData();
      form.append("type", type);
      form.append("file", blob, `${type.toLowerCase()}.jpg`);
      const response = await fetch(`/api/cases/${encodeURIComponent(currentCaseId)}/documents`, {
        method: "POST",
        body: form,
      });
      const payload: unknown = await response.json();
      const documentId = typeof payload === "object" && payload !== null &&
        "document" in payload && typeof payload.document === "object" && payload.document !== null &&
        "id" in payload.document && typeof payload.document.id === "string"
        ? payload.document.id
        : undefined;
      const error = typeof payload === "object" && payload !== null &&
        "error" in payload && typeof payload.error === "string"
        ? payload.error
        : undefined;
      results.push({ type, status: response.status, id: documentId, error });
    }
    return results;
  }, { currentCaseId: caseId, documentTypes: documents });

  return uploaded.map((item) => {
    if (item.status !== 201 || !item.id) {
      throw new Error(`Synthetic ${item.type} upload failed (${item.status}): ${item.error ?? "no document id"}`);
    }
    return { type: item.type, id: item.id };
  });
}

export async function extractAndConfirm(page: Page, documents: UploadedDocument[]): Promise<void> {
  await page.reload();
  for (const document of documents) {
    const card = page.locator(`#review-${document.id}`);
    await card.getByRole("button", { name: "Suggest fields from image" }).click();
    await expect(card.getByRole("button", { name: "Confirm these fields" })).toBeEnabled();
    await card.getByRole("button", { name: "Confirm these fields" }).click();
    await expect(card.locator('p[role="status"]')).toContainText("Fields confirmed.");
  }
}

export async function deleteCase(page: Page, caseId: string): Promise<void> {
  await page.goto(`/cases/${encodeURIComponent(caseId)}`);
  const deleteButton = page.getByRole("button", { name: "Delete farmer data" });
  if (await deleteButton.isVisible()) {
    page.once("dialog", (dialog) => dialog.accept());
    await deleteButton.click();
    await expect(page).toHaveURL(/\/$/);
  }
}
