import { prisma } from "../src/lib/db.ts";
import { deleteEncryptedFile } from "../src/lib/storage/encryptedLocalStorage.ts";

async function main() {
  const expiredDocuments = await prisma.uploadedDocument.findMany({
    where: { purgeAfter: { lte: new Date() } },
    select: { id: true, caseId: true },
    orderBy: { purgeAfter: "asc" },
  });

  let purged = 0;
  for (const document of expiredDocuments) {
    const deleted = await prisma.$transaction(async (transaction) => {
      await transaction.$queryRaw`SELECT id FROM cases WHERE id = ${document.caseId} FOR UPDATE`;
      const current = await transaction.uploadedDocument.findFirst({
        where: { id: document.id, purgeAfter: { lte: new Date() } },
        select: { id: true, storageKey: true },
      });
      if (!current) return false;
      await deleteEncryptedFile(current.storageKey);
      await transaction.uploadedDocument.delete({ where: { id: current.id } });
      await transaction.case.update({
        where: { id: document.caseId },
        data: { updatedAt: new Date() },
      });
      return true;
    });
    if (deleted) purged += 1;
  }

  console.log(`Purged ${purged} expired document(s).`);
}

main()
  .catch((error: unknown) => {
    console.error("Expired-document purge failed.", error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
