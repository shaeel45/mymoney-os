SELECT 'users ' || count(*) FROM "app"."User";
SELECT 'sessions ' || count(*) FROM "app"."Session";
SELECT 'deviceTokens ' || count(*) FROM "app"."DeviceToken";
SELECT 'accounts ' || count(*) FROM "app"."LedgerAccount";
SELECT 'counterparties ' || count(*) FROM "app"."Counterparty";
SELECT 'entries ' || count(*) FROM "app"."JournalEntry";
SELECT 'lines ' || count(*) FROM "app"."JournalLine";
SELECT 'audit ' || count(*) FROM "app"."AuditLog";
SELECT 'reconciliations ' || count(*) FROM "app"."Reconciliation";
SELECT 'Setting ' || count(*) FROM "app"."Setting";
SELECT 'Budget ' || count(*) FROM "app"."Budget";
SELECT 'RecurringRule ' || count(*) FROM "app"."RecurringRule";
SELECT 'Occurrence ' || count(*) FROM "app"."Occurrence";
SELECT 'Investment ' || count(*) FROM "app"."Investment";
SELECT 'Valuation ' || count(*) FROM "app"."Valuation";
SELECT 'InvestmentEvent ' || count(*) FROM "app"."InvestmentEvent";
SELECT 'Committee ' || count(*) FROM "app"."Committee";
SELECT 'CommitteePayment ' || count(*) FROM "app"."CommitteePayment";
SELECT 'Person ' || count(*) FROM "app"."Person";
SELECT 'ImportBatch ' || count(*) FROM "app"."ImportBatch";
SELECT 'ImportRow ' || count(*) FROM "app"."ImportRow";
SELECT 'Suggestion ' || count(*) FROM "app"."Suggestion";
SELECT 'balance ' || "accountId" || ' ' || sum(CASE WHEN "side" = 'DEBIT' THEN "amount" ELSE -"amount" END)
  FROM "app"."JournalLine" GROUP BY "accountId" ORDER BY "accountId";
SELECT 'broken_entries ' || count(*) FROM (
  SELECT e."id" FROM "app"."JournalEntry" e LEFT JOIN "app"."JournalLine" l ON l."entryId" = e."id"
  GROUP BY e."id"
  HAVING count(l."id") < 2 OR sum(CASE WHEN l."side" = 'DEBIT' THEN l."amount" ELSE -l."amount" END) <> 0
) AS broken;
SELECT 'triggers ' || count(*) FROM pg_trigger t
  JOIN pg_class c ON c.oid = t.tgrelid JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'app' AND NOT t.tgisinternal;
