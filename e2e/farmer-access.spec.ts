import { test, expect } from "playwright/test";
import pg from "pg";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { createCase, deleteCase, signIn, uploadSyntheticDocuments } from "./helpers";

test("farmer accounts can only read their linked case and cannot modify documents or checks", async ({ page, browser }) => {
  test.setTimeout(120_000);
  await signIn(page);
  const ownCase = await createCase(page);
  const otherCase = await createCase(page);
  let userId: string | undefined;
  const email = `synthetic-farmer-${crypto.randomUUID()}@example.test`;
  const password = "synthetic-farmer-test-password";
  const db = new pg.Client({ connectionString: process.env.DATABASE_URL });
  const farmerContext = await browser.newContext();
  try {
    await db.connect();
    const ownDocs = await uploadSyntheticDocuments(page, ownCase, ["BANK_PASSBOOK"]);
    const otherDocs = await uploadSyntheticDocuments(page, otherCase, ["BANK_PASSBOOK"]);
    const linked = await db.query(
      `SELECT f.id, o.name FROM cases c JOIN farmers f ON f.id = c."farmerId"
       JOIN organisations o ON o.id = f."organisationId" WHERE c.id = $1`,
      [ownCase],
    );
    await promisify(execFile)(process.execPath, ["--experimental-strip-types", "scripts/provision-user.ts"], {
      env: {
        ...process.env,
        BOOTSTRAP_EMAIL: email,
        BOOTSTRAP_PASSWORD: password,
        BOOTSTRAP_ROLE: "farmer",
        BOOTSTRAP_FARMER_ID: linked.rows[0].id,
        BOOTSTRAP_ORGANISATION_NAME: linked.rows[0].name,
        BOOTSTRAP_APPROVED_BY_EMAIL: process.env.DOCHECK_E2E_EMAIL,
      },
    });
    const account = await db.query("SELECT id FROM users WHERE email = $1", [email]);
    userId = account.rows[0].id;
    const farmerPage = await farmerContext.newPage();
    await farmerPage.goto("/login");
    await farmerPage.getByLabel("Email").fill(email);
    await farmerPage.getByLabel("Password").fill(password);
    await farmerPage.getByRole("button", { name: "Sign in", exact: true }).click();
    await expect(farmerPage).toHaveURL(/\/$/);
    const listed = await (await farmerPage.request.get("/api/cases")).json();
    expect(listed.cases.map((item: { id: string }) => item.id)).toEqual([ownCase]);
    expect((await farmerPage.request.get(`/api/cases/${ownCase}`)).status()).toBe(200);
    expect((await farmerPage.request.get(`/api/cases/${otherCase}`)).status()).toBe(404);
    expect((await farmerPage.request.get(`/api/cases/${otherCase}/loss-report`)).status()).toBe(404);
    expect((await farmerPage.request.get(`/api/documents/${ownDocs[0]!.id}`)).status()).toBe(200);
    expect((await farmerPage.request.get(`/api/documents/${otherDocs[0]!.id}`)).status()).toBe(404);
    await farmerPage.goto(`/cases/${ownCase}`);
    await expect(farmerPage.getByRole("heading", { name: "Add a document" })).toHaveCount(0);
    await expect(farmerPage.getByRole("button", { name: "Run consistency checks" })).toHaveCount(0);
    const origin = new URL(farmerPage.url()).origin;
    for (const path of [
      "/api/cases",
      `/api/cases/${ownCase}/documents`,
      `/api/cases/${ownCase}/checks`,
      `/api/cases/${ownCase}/loss-report`,
      `/api/documents/${ownDocs[0]!.id}/extract`,
    ]) {
      expect((await farmerPage.request.post(path, { headers: { origin }, data: {} })).status()).toBe(403);
    }
    expect((await farmerPage.request.put(`/api/documents/${ownDocs[0]!.id}/confirm`, {
      headers: { origin }, data: {},
    })).status()).toBe(403);
    await db.query('UPDATE users SET "farmerId" = NULL WHERE id = $1', [userId]);
    expect((await farmerPage.request.get("/api/cases")).status()).toBe(403);
  } finally {
    await farmerContext.close();
    await db.query('DELETE FROM audit_logs WHERE "actorUserId" = $1', [userId]);
    await db.query("DELETE FROM users WHERE id = $1", [userId]);
    await db.end();
    await deleteCase(page, ownCase);
    await deleteCase(page, otherCase);
  }
});
