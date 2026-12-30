-- CreateEnum
CREATE TYPE "app"."Frequency" AS ENUM ('MONTHLY', 'WEEKLY');

-- CreateEnum
CREATE TYPE "app"."Compliance" AS ENUM ('SHARIAH', 'CONVENTIONAL', 'UNSPECIFIED');

-- CreateEnum
CREATE TYPE "app"."InvestmentEventKind" AS ENUM ('CONTRIBUTION', 'REDEMPTION', 'INCOME');

-- CreateTable
CREATE TABLE "app"."Setting" (
    "key" TEXT NOT NULL,
    "value" TEXT NOT NULL,

    CONSTRAINT "Setting_pkey" PRIMARY KEY ("key")
);

-- CreateTable
CREATE TABLE "app"."Budget" (
    "id" TEXT NOT NULL,
    "categoryId" TEXT NOT NULL,
    "month" DATE NOT NULL,
    "limit" DECIMAL(18,2) NOT NULL,

    CONSTRAINT "Budget_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "app"."RecurringRule" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "type" "app"."EntryType" NOT NULL,
    "amount" DECIMAL(18,2) NOT NULL,
    "accountId" TEXT NOT NULL,
    "toAccountId" TEXT,
    "categoryId" TEXT,
    "isSalary" BOOLEAN NOT NULL DEFAULT false,
    "frequency" "app"."Frequency" NOT NULL,
    "startOn" DATE NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "RecurringRule_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "app"."Occurrence" (
    "id" TEXT NOT NULL,
    "ruleId" TEXT NOT NULL,
    "dueOn" DATE NOT NULL,
    "entryId" TEXT,

    CONSTRAINT "Occurrence_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "app"."Investment" (
    "id" TEXT NOT NULL,
    "accountId" TEXT NOT NULL,
    "category" TEXT NOT NULL DEFAULT 'Other',
    "compliance" "app"."Compliance" NOT NULL DEFAULT 'UNSPECIFIED',
    "maturityOn" DATE,

    CONSTRAINT "Investment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "app"."Valuation" (
    "id" TEXT NOT NULL,
    "investmentId" TEXT NOT NULL,
    "asOf" DATE NOT NULL,
    "value" DECIMAL(18,2) NOT NULL,

    CONSTRAINT "Valuation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "app"."InvestmentEvent" (
    "id" TEXT NOT NULL,
    "investmentId" TEXT NOT NULL,
    "entryId" TEXT NOT NULL,
    "kind" "app"."InvestmentEventKind" NOT NULL,

    CONSTRAINT "InvestmentEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "app"."Committee" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "installmentAmount" DECIMAL(18,2) NOT NULL,
    "totalInstallments" INTEGER NOT NULL,
    "frequency" "app"."Frequency" NOT NULL,
    "startOn" DATE NOT NULL,
    "expectedPayoutOn" DATE,
    "expectedPayout" DECIMAL(18,2) NOT NULL,
    "paidBefore" INTEGER NOT NULL DEFAULT 0,
    "payoutBefore" BOOLEAN NOT NULL DEFAULT false,
    "receivableAccountId" TEXT NOT NULL,
    "payableAccountId" TEXT NOT NULL,

    CONSTRAINT "Committee_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "app"."CommitteePayment" (
    "id" TEXT NOT NULL,
    "committeeId" TEXT NOT NULL,
    "number" INTEGER NOT NULL,
    "entryId" TEXT NOT NULL,

    CONSTRAINT "CommitteePayment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "app"."Person" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "receivableAccountId" TEXT,
    "payableAccountId" TEXT,
    "lentDueOn" DATE,
    "borrowedDueOn" DATE,

    CONSTRAINT "Person_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Budget_categoryId_month_key" ON "app"."Budget"("categoryId", "month");

-- CreateIndex
CREATE UNIQUE INDEX "Occurrence_entryId_key" ON "app"."Occurrence"("entryId");

-- CreateIndex
CREATE INDEX "Occurrence_ruleId_dueOn_idx" ON "app"."Occurrence"("ruleId", "dueOn");

-- CreateIndex
CREATE UNIQUE INDEX "Investment_accountId_key" ON "app"."Investment"("accountId");

-- CreateIndex
CREATE UNIQUE INDEX "Valuation_investmentId_asOf_key" ON "app"."Valuation"("investmentId", "asOf");

-- CreateIndex
CREATE UNIQUE INDEX "InvestmentEvent_entryId_key" ON "app"."InvestmentEvent"("entryId");

-- CreateIndex
CREATE UNIQUE INDEX "Committee_name_key" ON "app"."Committee"("name");

-- CreateIndex
CREATE UNIQUE INDEX "Committee_receivableAccountId_key" ON "app"."Committee"("receivableAccountId");

-- CreateIndex
CREATE UNIQUE INDEX "Committee_payableAccountId_key" ON "app"."Committee"("payableAccountId");

-- CreateIndex
CREATE UNIQUE INDEX "CommitteePayment_entryId_key" ON "app"."CommitteePayment"("entryId");

-- CreateIndex
CREATE INDEX "CommitteePayment_committeeId_idx" ON "app"."CommitteePayment"("committeeId");

-- CreateIndex
CREATE UNIQUE INDEX "Person_name_key" ON "app"."Person"("name");

-- CreateIndex
CREATE UNIQUE INDEX "Person_receivableAccountId_key" ON "app"."Person"("receivableAccountId");

-- CreateIndex
CREATE UNIQUE INDEX "Person_payableAccountId_key" ON "app"."Person"("payableAccountId");

-- AddForeignKey
ALTER TABLE "app"."Occurrence" ADD CONSTRAINT "Occurrence_ruleId_fkey" FOREIGN KEY ("ruleId") REFERENCES "app"."RecurringRule"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "app"."Valuation" ADD CONSTRAINT "Valuation_investmentId_fkey" FOREIGN KEY ("investmentId") REFERENCES "app"."Investment"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "app"."InvestmentEvent" ADD CONSTRAINT "InvestmentEvent_investmentId_fkey" FOREIGN KEY ("investmentId") REFERENCES "app"."Investment"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "app"."CommitteePayment" ADD CONSTRAINT "CommitteePayment_committeeId_fkey" FOREIGN KEY ("committeeId") REFERENCES "app"."Committee"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Links between planning items and ledger entries are only ever added.
CREATE TRIGGER "no_change" BEFORE UPDATE OR DELETE ON "app"."Occurrence"
  FOR EACH ROW EXECUTE FUNCTION "app"."reject_change"();
CREATE TRIGGER "no_change" BEFORE UPDATE OR DELETE ON "app"."InvestmentEvent"
  FOR EACH ROW EXECUTE FUNCTION "app"."reject_change"();
CREATE TRIGGER "no_change" BEFORE UPDATE OR DELETE ON "app"."CommitteePayment"
  FOR EACH ROW EXECUTE FUNCTION "app"."reject_change"();

-- Accounts created earlier join the investment list and the people ledger.
INSERT INTO "app"."Investment" ("id", "accountId")
  SELECT gen_random_uuid()::text, "id" FROM "app"."LedgerAccount" WHERE "kind" = 'INVESTMENT';
INSERT INTO "app"."Person" ("id", "name", "receivableAccountId")
  SELECT gen_random_uuid()::text, "name", "id" FROM "app"."LedgerAccount" WHERE "kind" = 'RECEIVABLE';
UPDATE "app"."Person" p SET "payableAccountId" = a."id"
  FROM "app"."LedgerAccount" a WHERE a."kind" = 'PAYABLE' AND a."name" = p."name";
INSERT INTO "app"."Person" ("id", "name", "payableAccountId")
  SELECT gen_random_uuid()::text, a."name", a."id" FROM "app"."LedgerAccount" a
  WHERE a."kind" = 'PAYABLE' AND NOT EXISTS (SELECT 1 FROM "app"."Person" p WHERE p."name" = a."name");
