-- CreateTable
CREATE TABLE "Block" (
    "blockerID" TEXT NOT NULL,
    "blockedID" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Block_pkey" PRIMARY KEY ("blockerID","blockedID")
);

-- CreateTable
CREATE TABLE "Mute" (
    "muterID" TEXT NOT NULL,
    "mutedID" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Mute_pkey" PRIMARY KEY ("muterID","mutedID")
);

-- CreateIndex
CREATE INDEX "Block_blockedID_idx" ON "Block"("blockedID");

-- CreateIndex
CREATE INDEX "Mute_mutedID_idx" ON "Mute"("mutedID");

-- AddForeignKey
ALTER TABLE "Block" ADD CONSTRAINT "Block_blockerID_fkey" FOREIGN KEY ("blockerID") REFERENCES "User"("userID") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Block" ADD CONSTRAINT "Block_blockedID_fkey" FOREIGN KEY ("blockedID") REFERENCES "User"("userID") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Mute" ADD CONSTRAINT "Mute_muterID_fkey" FOREIGN KEY ("muterID") REFERENCES "User"("userID") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Mute" ADD CONSTRAINT "Mute_mutedID_fkey" FOREIGN KEY ("mutedID") REFERENCES "User"("userID") ON DELETE CASCADE ON UPDATE CASCADE;
