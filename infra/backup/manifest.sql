SELECT 'users ' || count(*) FROM "app"."User";
SELECT 'sessions ' || count(*) FROM "app"."Session";
SELECT 'accounts ' || count(*) FROM "app"."LedgerAccount";
SELECT 'counterparties ' || count(*) FROM "app"."Counterparty";
SELECT 'entries ' || count(*) FROM "app"."JournalEntry";
SELECT 'lines ' || count(*) FROM "app"."JournalLine";
SELECT 'audit ' || count(*) FROM "app"."AuditLog";
SELECT 'reconciliations ' || count(*) FROM "app"."Reconciliation";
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
