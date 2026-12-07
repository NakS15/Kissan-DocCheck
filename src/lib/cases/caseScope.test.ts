import { test } from "node:test";
import assert from "node:assert/strict";
import { caseOrganizationScope, findCaseForOrganization } from "./caseScope.ts";

type TestCase = { id: string; organisationId: string };

test("case reads are constrained to the authenticated user's organisation", () => {
  const cases: TestCase[] = [
    { id: "case-a", organisationId: "org-a" },
    { id: "case-b", organisationId: "org-b" },
  ];
  const scope = caseOrganizationScope("org-a");

  const visible = cases.filter(
    (item) => item.organisationId === scope.farmer.is.organisationId,
  );

  assert.deepEqual(visible.map((item) => item.id), ["case-a"]);
  assert.equal(visible.some((item) => item.id === "case-b"), false);
});

test("a case belonging to another organisation is not returned by the scoped lookup", async () => {
  const cases: TestCase[] = [
    { id: "case-a", organisationId: "org-a" },
    { id: "case-b", organisationId: "org-b" },
  ];
  const result = await findCaseForOrganization(
    async ({ where }) =>
      cases.find(
        (item) =>
          item.id === where.id &&
          item.organisationId === where.farmer.is.organisationId,
      ) ?? null,
    "case-b",
    "org-a",
  );

  assert.equal(result, null);
});

test("a farmer cannot read another farmer's case in the same organisation", async () => {
  const result = await findCaseForOrganization(
    async ({ where }) => {
      const other = { id: "case-b", organisationId: "org-a", farmerId: "farmer-b" };
      return other.id === where.id && other.organisationId === where.farmer.is.organisationId &&
        other.farmerId === where.farmerId ? other : null;
    },
    "case-b",
    "org-a",
    "farmer-a",
  );
  assert.equal(result, null);
});
