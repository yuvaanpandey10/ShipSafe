/*
  Warnings:

  - A unique constraint covering the columns `[id,ownerUserId]` on the table `Repository` will be added. If there are existing duplicate values, this will fail.

*/
-- CreateEnum
CREATE TYPE "ReleaseStatus" AS ENUM ('REVIEW', 'PUBLISHING', 'TAG_CREATED', 'PUBLISHED', 'BLOCKED', 'FAILED', 'CANCELLED');

-- CreateTable
CREATE TABLE "Release" (
    "id" TEXT NOT NULL,
    "ownerUserId" TEXT NOT NULL,
    "repositoryId" TEXT NOT NULL,
    "status" "ReleaseStatus" NOT NULL DEFAULT 'REVIEW',
    "idempotencyKey" TEXT NOT NULL,
    "releaseBranch" TEXT NOT NULL,
    "targetCommitSha" TEXT NOT NULL,
    "version" TEXT NOT NULL,
    "tag" TEXT NOT NULL,
    "changelog" TEXT NOT NULL,
    "readinessSnapshot" JSONB NOT NULL,
    "confirmedAt" TIMESTAMP(3),
    "tagCreatedAt" TIMESTAMP(3),
    "publishedAt" TIMESTAMP(3),
    "failureStage" TEXT,
    "failureCode" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Release_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Release_ownerUserId_repositoryId_createdAt_idx" ON "Release"("ownerUserId", "repositoryId", "createdAt");

-- CreateIndex
CREATE INDEX "Release_status_updatedAt_idx" ON "Release"("status", "updatedAt");

-- CreateIndex
CREATE UNIQUE INDEX "Release_ownerUserId_idempotencyKey_key" ON "Release"("ownerUserId", "idempotencyKey");

-- CreateIndex
CREATE UNIQUE INDEX "Repository_id_ownerUserId_key" ON "Repository"("id", "ownerUserId");

-- AddForeignKey
ALTER TABLE "Release" ADD CONSTRAINT "Release_ownerUserId_fkey" FOREIGN KEY ("ownerUserId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Release" ADD CONSTRAINT "Release_repositoryId_ownerUserId_fkey" FOREIGN KEY ("repositoryId", "ownerUserId") REFERENCES "Repository"("id", "ownerUserId") ON DELETE CASCADE ON UPDATE CASCADE;
