-- Run as the owner after every `prisma migrate deploy`. Least privilege for each role.
REVOKE ALL ON SCHEMA "app" FROM PUBLIC;
GRANT USAGE ON SCHEMA "app" TO mymoney_app, mymoney_backup;

GRANT SELECT, INSERT, UPDATE ON "app"."User", "app"."Session", "app"."DeviceToken", "app"."LedgerAccount", "app"."Counterparty" TO mymoney_app;
GRANT SELECT, INSERT ON "app"."JournalEntry", "app"."JournalLine", "app"."AuditLog" TO mymoney_app;
GRANT UPDATE ("notes") ON "app"."JournalEntry" TO mymoney_app;
GRANT SELECT ON "app"."BackupRun" TO mymoney_app;
GRANT SELECT, INSERT ON "app"."Reconciliation" TO mymoney_app;
GRANT SELECT, INSERT, UPDATE ON "app"."Setting", "app"."RecurringRule", "app"."Investment", "app"."Valuation", "app"."Committee", "app"."Person" TO mymoney_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON "app"."Budget" TO mymoney_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON "app"."ImportBatch", "app"."ImportRow" TO mymoney_app;
GRANT SELECT, INSERT, UPDATE ON "app"."Suggestion" TO mymoney_app;
GRANT SELECT, INSERT ON "app"."Occurrence", "app"."InvestmentEvent", "app"."CommitteePayment" TO mymoney_app;

GRANT SELECT ON ALL TABLES IN SCHEMA "app" TO mymoney_backup;
GRANT INSERT, UPDATE ON "app"."BackupRun" TO mymoney_backup;
