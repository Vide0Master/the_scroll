-- CreateEnum
CREATE TYPE "ViolationSource" AS ENUM ('AUTO', 'AUDIT');

-- AlterEnum
ALTER TYPE "ReportReason" ADD VALUE 'OFF_TOPIC';

-- CreateTable
CREATE TABLE "VectorViolation" (
    "id" TEXT NOT NULL,
    "authorID" TEXT NOT NULL,
    "postID" TEXT NOT NULL,
    "source" "ViolationSource" NOT NULL,
    "cosine" DOUBLE PRECISION,
    "moderatorID" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "cancelledAt" TIMESTAMP(3),
    "cancelledByID" TEXT,

    CONSTRAINT "VectorViolation_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "VectorViolation_authorID_createdAt_idx" ON "VectorViolation"("authorID", "createdAt" DESC);
