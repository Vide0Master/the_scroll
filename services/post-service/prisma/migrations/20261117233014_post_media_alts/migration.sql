-- AlterTable
ALTER TABLE "Post" ADD COLUMN     "mediaAlts" TEXT[] DEFAULT ARRAY[]::TEXT[];
