ALTER TYPE "UserRole" ADD VALUE 'farmer';
ALTER TABLE "users" ADD COLUMN "farmerId" TEXT;
ALTER TABLE "users" ADD CONSTRAINT "users_farmerId_fkey"
  FOREIGN KEY ("farmerId") REFERENCES "farmers"("id") ON DELETE SET NULL ON UPDATE CASCADE;
