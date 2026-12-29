# MyMoney OS: rules for anyone (person or agent) changing this code

## Scope and process
- Private, single-user Android personal finance app. PKR, Asia/Karachi.
- Work one milestone at a time and get the owner's approval before the next one.
- Current state: Milestone 1 (backend) delivered; Milestone 2 (Android app) not started.
- Never invent balances or transactions, and never use fake production data.
- Do not report tests as passing unless they were run.
- No destructive database operation without explicit approval.

## Accounting rules
- Only `LedgerService` writes journal entries. Every entry balances and posts in one transaction.
- Posted entries are never edited or deleted; correct them with a reversal. Only notes may change.
- Money is a decimal string in the API and NUMERIC(18,2) in PostgreSQL. Never a JavaScript number.
- Balances are summed from journal lines, never stored.
- Database triggers enforce these rules; keep them when changing the schema.

## Data and security
- Supabase is only a PostgreSQL host: no supabase-js, Supabase Auth, Storage or Edge Functions.
- No database URL or Supabase key in the mobile app.
- Never log amounts, descriptions, passwords or tokens, or put them in audit metadata.
- Tests run only against a local database.

## Changing the database
- Change `schema.prisma`, create a migration with `prisma migrate dev` on local Docker, review the SQL.
- New tables need explicit lines in `infra/db/grants.sql` and `infra/backup/manifest.sql`.
- Back up before `prisma migrate deploy`, and run `grants.sql` after it.
- Keep Prisma pinned to 7.10.x.
