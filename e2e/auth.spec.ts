import { test, expect } from "playwright/test";
import { createCase, deleteCase, signIn } from "./helpers";

test("does not submit credentials before the sign-in form hydrates", async ({ browser }) => {
  const context = await browser.newContext({ javaScriptEnabled: false });
  try {
    const page = await context.newPage();
    await page.goto("/login");
    const form = page.locator("form");
    await expect(form).toHaveAttribute("method", "post");
    await expect(form.getByRole("button", { name: "Sign in" })).toBeDisabled();
  } finally {
    await context.close();
  }
});

test("keeps unauthenticated visitors out of case pages and API data", async ({ page }) => {
  const apiResponse = await page.request.get("/api/cases");
  expect(apiResponse.status()).toBe(401);

  await page.goto("/cases/new");
  await expect(page).toHaveURL(/\/login$/);
  await expect(page.getByRole("heading", { name: "Sign in to DocCheck" })).toBeVisible();
  const reminder = "/api/cases/nonexistent/loss-report";
  expect((await page.request.get(reminder)).status()).toBe(401);
  expect((await page.request.post(reminder, {
    headers: { origin: new URL(page.url()).origin },
    data: { occurredAt: null },
  })).status()).toBe(401);

  if (process.env.DATABASE_URL) {
    await page.getByLabel("Email").fill("invalid-user@example.test");
    await page.getByLabel("Password").fill("invalid-password-for-e2e");
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page.locator("form").getByRole("alert")).toContainText("Sign-in failed");
    await expect(page).toHaveURL(/\/login$/);
  }
});

test("keeps the operator dashboard usable on a phone", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await signIn(page);
  const caseId = await createCase(page);
  try {
    await page.goto("/");
    await expect(page.getByRole("heading", { name: "Document cases" }).first()).toBeVisible();
    await expect(page.getByRole("heading", { name: "How it works" })).toBeVisible();
    await expect(page.locator(`.dashboard-case a[href="/cases/${caseId}"]`)).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  } finally {
    await deleteCase(page, caseId);
  }
});
