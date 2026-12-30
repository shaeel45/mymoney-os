-- CreateTable
CREATE TABLE "app"."Reconciliation" (
    "id" TEXT NOT NULL,
    "accountId" TEXT NOT NULL,
    "asOf" DATE NOT NULL,
    "statementBalance" DECIMAL(18,2) NOT NULL,
    "ledgerBalance" DECIMAL(18,2) NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Reconciliation_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Reconciliation_accountId_asOf_idx" ON "app"."Reconciliation"("accountId", "asOf");

-- AddForeignKey
ALTER TABLE "app"."Reconciliation" ADD CONSTRAINT "Reconciliation_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "app"."LedgerAccount"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- A reconciliation records what was seen at the time; it is never rewritten.
CREATE TRIGGER "no_change" BEFORE UPDATE OR DELETE ON "app"."Reconciliation"
  FOR EACH ROW EXECUTE FUNCTION "app"."reject_change"();
