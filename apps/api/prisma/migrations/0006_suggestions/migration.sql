-- CreateEnum
CREATE TYPE "app"."SuggestionSource" AS ENUM ('NOTIFICATION', 'RECEIPT', 'ASSISTANT');

-- CreateEnum
CREATE TYPE "app"."SuggestionStatus" AS ENUM ('PENDING', 'CONFIRMED', 'REJECTED');

-- CreateTable
CREATE TABLE "app"."Suggestion" (
    "id" TEXT NOT NULL,
    "source" "app"."SuggestionSource" NOT NULL,
    "fingerprint" TEXT NOT NULL,
    "moneyIn" BOOLEAN NOT NULL DEFAULT false,
    "amount" DECIMAL(18,2),
    "occurredOn" DATE NOT NULL,
    "description" TEXT NOT NULL,
    "detail" TEXT,
    "accountId" TEXT,
    "categoryId" TEXT,
    "toAccountId" TEXT,
    "status" "app"."SuggestionStatus" NOT NULL DEFAULT 'PENDING',
    "entryId" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Suggestion_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Suggestion_fingerprint_key" ON "app"."Suggestion"("fingerprint");

-- CreateIndex
CREATE INDEX "Suggestion_status_idx" ON "app"."Suggestion"("status");
