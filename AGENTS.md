# MyMoney OS: rules for anyone (person or agent) changing this code

## Scope and process
- Private, single-user Android personal finance app. PKR, Asia/Karachi.
- Work one milestone at a time and get the owner's approval before the next one.
- Current state: Milestones 1 to 7 delivered (app not yet confirmed on a device). Milestone 8 (production readiness) not started.
- Never invent balances or transactions, and never use fake production data.
- Do not report tests as passing unless they were run.
- No destructive database operation without explicit approval.

## Accounting rules
- Only `LedgerService` writes journal entries. Every entry balances and posts in one transaction.
- Posted entries are never edited or deleted; correct them with a reversal. Only notes may change.
- Money is a decimal string in the API and NUMERIC(18,2) in PostgreSQL. Never a JavaScript number.
- Balances are summed from journal lines, never stored.
- Database triggers enforce these rules; keep them when changing the schema.

## Planning modules
- Whether something is paid is derived from its ledger entry not being reversed; never store a paid flag.
- Unrealized gain or loss is never posted to the ledger.
- Check outstanding amounts inside the posting transaction, after taking the lock.

## Imports
- Nothing posts without the owner's confirmation.
- Duplicate and cut-off checks are repeated under a lock when posting.
- Do not log file contents or PDF passwords, and do not keep uploaded files.
- Add a parser test for each new bank layout, using data with private details removed.

## Automation and assistant
- Captured, scanned or proposed items are suggestions. Only the owner's confirmation posts them.
- Never store one-time codes, PINs, passwords or full account numbers. Never request SMS permission,
  scrape a banking app or ask for bank credentials.
- Assistant tools are read-only apart from proposing a suggestion. Totals are computed by the server.
- Do not log notification text, receipt text or conversations.

## Data and security
- Supabase is only a PostgreSQL host: no supabase-js, Supabase Auth, Storage or Edge Functions.
- No database URL or Supabase key in the mobile app.
- Never log amounts, descriptions, passwords or tokens, or put them in audit metadata.
- Tests run only against a local database.

## Mobile app
- Balances and totals come from the server; the app never calculates an authoritative figure.
- Every posting sends an idempotency key, and a retry reuses it.
- Only one token refresh may run at a time.
- Keep tokens and queued entries in secure storage.

## Changing the database
- Change `schema.prisma`, create a migration with `prisma migrate dev` on local Docker, review the SQL.
- New tables need explicit lines in `infra/db/grants.sql` and `infra/backup/manifest.sql`.
- Back up before `prisma migrate deploy`, and run `grants.sql` after it.
- Keep Prisma pinned to 7.10.x.
