-- CreateTable
CREATE TABLE "Repost" (
    "postID" TEXT NOT NULL,
    "userID" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Repost_pkey" PRIMARY KEY ("postID","userID")
);

-- CreateIndex
CREATE INDEX "Repost_userID_createdAt_idx" ON "Repost"("userID", "createdAt" DESC);

-- AddForeignKey
ALTER TABLE "Repost" ADD CONSTRAINT "Repost_postID_fkey" FOREIGN KEY ("postID") REFERENCES "Post"("postID") ON DELETE CASCADE ON UPDATE CASCADE;
