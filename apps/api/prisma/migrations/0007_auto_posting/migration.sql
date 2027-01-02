-- Opaque device tokens for native background notification capture.
CREATE TABLE "app"."DeviceToken" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "familyId" TEXT NOT NULL,
    "name" TEXT,
    "tokenHash" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "revokedAt" TIMESTAMPTZ(3),

    CONSTRAINT "DeviceToken_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "DeviceToken_tokenHash_key" ON "app"."DeviceToken"("tokenHash");

-- CreateIndex
CREATE INDEX "DeviceToken_familyId_idx" ON "app"."DeviceToken"("familyId");

-- AddForeignKey
ALTER TABLE "app"."DeviceToken" ADD CONSTRAINT "DeviceToken_userId_fkey" FOREIGN KEY ("userId") REFERENCES "app"."User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Original notification time, used to pair opposite alerts into one transfer.
ALTER TABLE "app"."Suggestion" ADD COLUMN "notifiedAt" TIMESTAMPTZ(3);

-- CreateIndex
CREATE INDEX "Suggestion_notifiedAt_idx" ON "app"."Suggestion"("notifiedAt");
