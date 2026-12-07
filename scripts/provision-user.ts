import { prisma } from "../src/lib/db.ts";
import { hashPassword } from "../src/lib/auth/password.ts";
import { assertNoFullAadhaar } from "../src/lib/security/aadhaarGuard.ts";

async function main() {
  const email = process.env.BOOTSTRAP_EMAIL?.trim().toLowerCase();
  const password = process.env.BOOTSTRAP_PASSWORD;
  const organisationName = process.env.BOOTSTRAP_ORGANISATION_NAME?.trim();
  const role = process.env.BOOTSTRAP_ROLE ?? "admin";

  if (!email || !password || !organisationName) {
    throw new Error("Set BOOTSTRAP_EMAIL, BOOTSTRAP_PASSWORD, and BOOTSTRAP_ORGANISATION_NAME.");
  }
  if (role !== "admin" && role !== "operator" && role !== "farmer") {
    throw new Error("BOOTSTRAP_ROLE must be admin, operator, or farmer.");
  }
  assertNoFullAadhaar({ email, organisationName });

  const passwordHash = await hashPassword(password);
  const existingUser = await prisma.user.findUnique({ where: { email }, select: { id: true } });
  if (existingUser) throw new Error("That email already has an account; no changes were made.");

  const organisation = await prisma.organisation.findFirst({
    where: { name: organisationName },
    select: { id: true },
  });
  const farmerId = process.env.BOOTSTRAP_FARMER_ID;
  const approvedByEmail = process.env.BOOTSTRAP_APPROVED_BY_EMAIL?.trim().toLowerCase();
  let approvedById: string | undefined;
  if (role === "farmer") {
    if (!organisation || !farmerId || !approvedByEmail) {
      throw new Error("Farmer accounts require an existing organisation, BOOTSTRAP_FARMER_ID, and BOOTSTRAP_APPROVED_BY_EMAIL.");
    }
    const farmer = await prisma.farmer.findFirst({
      where: { id: farmerId, organisationId: organisation.id },
      select: { id: true },
    });
    const approver = await prisma.user.findFirst({
      where: { email: approvedByEmail, organisationId: organisation.id, active: true, role: { in: ["admin", "operator"] } },
      select: { id: true },
    });
    if (!farmer || !approver) throw new Error("The farmer and active approving operator must belong to the same organisation.");
    approvedById = approver.id;
  }
  const user = await prisma.$transaction(async (transaction) => {
    const created = await transaction.user.create({
    data: {
      email,
      passwordHash,
      role,
      ...(role === "farmer" ? { farmer: { connect: { id: farmerId } } } : {}),
      organisation: organisation
        ? { connect: { id: organisation.id } }
        : { create: { name: organisationName } },
    },
    select: { id: true, email: true, role: true },
    });
    if (approvedById && organisation) {
      await transaction.auditLog.create({
        data: {
          organisationId: organisation.id,
          actorUserId: approvedById,
          action: "FARMER_ACCOUNT_LINKED",
          resourceType: "User",
          resourceId: created.id,
          metadata: { farmerId },
        },
      });
    }
    return created;
  });

  console.log(`Created ${user.role} account ${user.email} (${user.id}).`);
}

main()
  .catch((error: unknown) => {
    console.error("User provisioning failed.", error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
