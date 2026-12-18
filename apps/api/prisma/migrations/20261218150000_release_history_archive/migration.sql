-- Add reversible archive metadata for published ShipSafe history records.
ALTER TABLE "Release" ADD COLUMN "archivedAt" TIMESTAMP(3);

CREATE INDEX "Release_ownerUserId_archivedAt_createdAt_idx"
  ON "Release"("ownerUserId", "archivedAt", "createdAt");
