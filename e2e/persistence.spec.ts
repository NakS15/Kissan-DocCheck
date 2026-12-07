import { test, expect } from "playwright/test";
import pg from "pg";
import {
  createCase,
  deleteCase,
  extractAndConfirm,
  signIn,
  uploadSyntheticDocuments,
} from "./helpers";

test("uses event time for the reminder and retains confirmed fields after reload", async ({ page }) => {
  await signIn(page);
  const caseId = await createCase(page);
  const db = new pg.Client({ connectionString: process.env.DATABASE_URL });
  try {
    await db.connect();
    await db.query('UPDATE "cases" SET "lossReportStartedAt" = NOW() WHERE id = $1', [caseId]);
    await page.reload();
    const timer = page.locator(".loss-report-timer");
    await expect(timer).toContainText("No loss-event time is recorded");
    const invalidStatuses = await page.evaluate(async (id) => {
      const url = `/api/cases/${encodeURIComponent(id)}/loss-report`;
      const headers = { "Content-Type": "application/json" };
      return Promise.all([
        fetch(url, { method: "POST", headers, body: JSON.stringify({ occurredAt: new Date(Date.now() + 86_400_000).toISOString() }) }),
        fetch(url, { method: "POST", headers, body: JSON.stringify({ occurredAt: "2026-01-01T10:00" }) }),
        fetch(url, { method: "POST", headers, body: "{}" }),
      ]).then((responses) => responses.map((response) => response.status));
    }, caseId);
    expect(invalidStatuses).toEqual([400, 400, 400]);

    const eventTime = await page.evaluate(() => {
      const date = new Date(Date.now() - 49 * 3_600_000);
      return new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
    });
    await timer.getByLabel("Loss event date and time (device local time)").fill(eventTime);
    await timer.getByRole("button", { name: "Save event time" }).click();
    await expect(timer.getByRole("status")).toContainText("remaining in the reminder window");
    const savedTimer = await page.evaluate(async (id) => {
      const response = await fetch(`/api/cases/${encodeURIComponent(id)}/loss-report`);
      return response.json();
    }, caseId);
    expect(new Date(savedTimer.deadlineAt).getTime() - new Date(savedTimer.occurredAt).getTime())
      .toBe(72 * 3_600_000);
    expect(savedTimer.remainingMs).toBeLessThan(24 * 3_600_000);

    const documents = await uploadSyntheticDocuments(page, caseId, ["BANK_PASSBOOK"]);
    await extractAndConfirm(page, documents);
    await page.getByRole("button", { name: "Run consistency checks" }).click();
    await expect(page.getByTestId("check-results")).toContainText("Less than 24 hours remained");

    const bankCard = page.locator(`#review-${documents[0]?.id}`);
    await expect(bankCard.getByLabel("Account holder name", { exact: true })).toHaveValue("Test Farmer Alpha");
    await page.reload();
    await expect(page.locator(".loss-report-timer").getByRole("status"))
      .toContainText("remaining in the reminder window");
    const restoredCard = page.locator(`#review-${documents[0]?.id}`);
    await expect(restoredCard.locator(".status-pill.status-ok")).toContainText("Fields confirmed.");
    await expect(restoredCard.getByLabel("Account holder name", { exact: true })).toHaveValue("Test Farmer Alpha");
    await expect(page.getByTestId("check-results")).toBeVisible();
    await db.query('UPDATE "check_runs" SET "configVersion" = $1 WHERE "caseId" = $2', [
      "pmfby-maharashtra-2026-12-06.v1",
      caseId,
    ]);
    await page.reload();
    await expect(page.getByTestId("check-results")).toHaveCount(0);
    await page.getByRole("button", { name: "Run consistency checks" }).click();
    await expect(page.getByTestId("check-results")).toBeVisible();

    let releaseResponse = () => {};
    let signalResponseReady = () => {};
    const responseReady = new Promise<void>((resolve) => { signalResponseReady = resolve; });
    const responseGate = new Promise<void>((resolve) => { releaseResponse = resolve; });
    const checksRoute = `**/api/cases/${caseId}/checks`;
    await page.route(checksRoute, async (route) => {
      const response = await route.fetch();
      signalResponseReady();
      await responseGate;
      await route.fulfill({ response });
    });
    await page.getByRole("button", { name: "Run consistency checks" }).click();
    await responseReady;
    const expiredTime = await page.evaluate(() => {
      const date = new Date(Date.now() - 73 * 3_600_000);
      return new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
    });
    await timer.getByLabel("Loss event date and time (device local time)").fill(expiredTime);
    await timer.getByRole("button", { name: "Save event time" }).click();
    await expect(timer.getByRole("status")).toContainText("reminder window has passed");
    releaseResponse();
    await expect(page.getByRole("button", { name: "Run consistency checks" })).toBeEnabled();
    await page.unroute(checksRoute);
    await expect(page.getByTestId("check-results")).toHaveCount(0);
    await db.query(
      'UPDATE "check_runs" SET "createdAt" = (SELECT "updatedAt" FROM "cases" WHERE id = $1) WHERE "caseId" = $1',
      [caseId],
    );
    await page.reload();
    await expect(page.getByTestId("check-results")).toHaveCount(0);
    await page.getByRole("button", { name: "Run consistency checks" }).click();
    await expect(page.getByTestId("check-results")).toContainText("local reporting reminder window has passed");
    await timer.getByRole("button", { name: "Clear event time" }).click();
    await expect(timer).toContainText("No loss-event time is recorded");
    await expect(page.getByTestId("check-results")).toHaveCount(0);

    const audit = await db.query(
      'SELECT metadata FROM "audit_logs" WHERE "resourceId" = $1 AND action = $2 ORDER BY "createdAt"',
      [caseId, "LOSS_OCCURRENCE_TIME_SET"],
    );
    expect(audit.rows).toHaveLength(3);
    expect(audit.rows[0].metadata.previousOccurredAt).toBeNull();
    expect(audit.rows[1].metadata.previousOccurredAt).toBe(audit.rows[0].metadata.occurredAt);
    expect(audit.rows[2].metadata.occurredAt).toBeNull();
  } finally {
    await db.end();
    await deleteCase(page, caseId);
  }
});
