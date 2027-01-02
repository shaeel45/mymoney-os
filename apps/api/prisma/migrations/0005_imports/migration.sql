-- CreateEnum
CREATE TYPE "app"."RowStatus" AS ENUM ('NEW', 'DUPLICATE', 'MATCH', 'BEFORE_CUTOFF', 'INVALID');

-- CreateEnum
CREATE TYPE "app"."RowDecision" AS ENUM ('IMPORT', 'LINK', 'SKIP');

-- CreateTable
CREATE TABLE "app"."ImportBatch" (
    "id" TEXT NOT NULL,
    "accountId" TEXT NOT NULL,
    "fileName" TEXT NOT NULL,
    "fileSha256" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "table" JSONB NOT NULL,
    "mapping" JSONB,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ImportBatch_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "app"."ImportRow" (
    "id" TEXT NOT NULL,
    "batchId" TEXT NOT NULL,
    "accountId" TEXT NOT NULL,
    "line" INTEGER NOT NULL,
    "date" DATE,
    "description" TEXT NOT NULL,
    "reference" TEXT,
    "amount" DECIMAL(18,2),
    "balance" DECIMAL(18,2),
    "fingerprint" TEXT NOT NULL,
    "ordinal" INTEGER NOT NULL,
    "status" "app"."RowStatus" NOT NULL,
    "decision" "app"."RowDecision" NOT NULL,
    "categoryId" TEXT,
    "otherAccountId" TEXT,
    "matchEntryId" TEXT,
    "note" TEXT,
    "entryId" TEXT,

    CONSTRAINT "ImportRow_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ImportBatch_accountId_idx" ON "app"."ImportBatch"("accountId");

-- CreateIndex
CREATE INDEX "ImportRow_batchId_idx" ON "app"."ImportRow"("batchId");

-- CreateIndex
CREATE INDEX "ImportRow_accountId_fingerprint_idx" ON "app"."ImportRow"("accountId", "fingerprint");

-- AddForeignKey
ALTER TABLE "app"."ImportRow" ADD CONSTRAINT "ImportRow_batchId_fkey" FOREIGN KEY ("batchId") REFERENCES "app"."ImportBatch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Once a statement line is tied to a ledger entry, that record is kept as it was.
CREATE FUNCTION "app"."saved_import_row_fixed"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD."entryId" IS NOT NULL THEN
    RAISE EXCEPTION 'LEDGER_IMMUTABLE: a saved import line cannot be changed';
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER "saved_import_row_fixed" BEFORE UPDATE OR DELETE ON "app"."ImportRow"
  FOR EACH ROW EXECUTE FUNCTION "app"."saved_import_row_fixed"();
