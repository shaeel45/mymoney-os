# MyMoney OS: backend (Milestone 1)

NestJS 11, Prisma 7.10, PostgreSQL 17. There is no Android app yet.

## Local setup

Needs Node 22+, Docker and a bash shell (Git Bash or WSL on Windows).

```bash
npm install
npm run db:up
cp apps/api/.env.example apps/api/.env        # set JWT_SECRET and a password for mymoney_app
npm run build
npm run migrate

PSQL="docker compose -f infra/docker-compose.yml exec -T db psql -U postgres -d mymoney -v ON_ERROR_STOP=1"
$PSQL < infra/db/roles.sql
$PSQL < infra/db/grants.sql
docker compose -f infra/docker-compose.yml exec db psql -U postgres -d mymoney -c '\password mymoney_app'

OWNER_EMAIL=you@example.com OWNER_PASSWORD='at-least-12-characters' npm run create-owner
npm start                                     # http://127.0.0.1:3000/v1/health
```

`create-owner` runs once. It creates your login, the five accounts (no balances) and starter categories.

## Tests

```bash
npm run db:up
npm test
```

Tests drop and recreate a local database named `mymoney_test`. They refuse remote servers.

## API

All routes are under `/v1`. Except login, refresh and health, send `Authorization: Bearer <accessToken>`.
Posting routes (marked *) also need an `Idempotency-Key` header: a new random value per intended entry,
reused only when retrying that same entry. Amounts are strings, e.g. `"1500.50"`.

| Route | Purpose |
| --- | --- |
| `POST /auth/login`, `/auth/refresh`, `/auth/logout` | Session |
| `GET`, `POST /accounts`; `PATCH /accounts/:id` | Accounts, including investment, receivable, payable |
| `GET /accounts/summary` | Assets, liabilities, net worth, liquid assets |
| `POST /accounts/:id/opening-balance` * | One active opening balance per account |
| `GET`, `POST /categories` | Income and expense categories |
| `GET /transactions`, `/transactions/:id` | Filters: `accountId`, `from`, `to`, `cursor`, `limit` |
| `POST /transactions` * | `INCOME`, `EXPENSE`, `TRANSFER`, `REFUND`, `ADJUSTMENT` |
| `POST /transactions/:id/reverse` * | Correct a posted entry |
| `PATCH /transactions/:id` | Notes only |
| `GET /audit`, `GET /backups/latest` | History and backup age |

```json
{"type": "EXPENSE", "accountId": "...", "categoryId": "...", "amount": "250", "description": "Lunch"}
{"type": "TRANSFER", "fromAccountId": "...", "toAccountId": "...", "amount": "5000", "description": "To wallet"}
```

Lending, borrowing, repayments and investment purchases are transfers to or from a
`RECEIVABLE`, `PAYABLE` or `INVESTMENT` account.

## Supabase

1. Create a project (the region is hard to change later). Turn the Data API off, turn on
   "Enforce SSL", enable MFA on your account and download the CA certificate to `infra/supabase/`.
2. Copy the **Session pooler** (port 5432) connection string from the Connect panel.
3. Migration URL: the `postgres` user, plus
   `?schema=app&sslmode=require&sslaccept=strict&sslcert=<absolute path to the certificate>`.
4. `npm run migrate`, then run `roles.sql`, `grants.sql` and `supabase/harden.sql` as `postgres`.
   Set strong passwords for `mymoney_app` and `mymoney_backup`.
5. Runtime URL: user `mymoney_app.<project-ref>`, with `DATABASE_CA_CERT` set.

Leave row-level security off for the `app` schema: grants control access, and RLS without policies
would hide every row from the API.

## Backups

Create a key pair once: `age-keygen -o mymoney.key`. Keep that file offline in two places and out of
this repository. Only the public key (`age1...`) goes to the backup job. **Without the private key the
backups cannot be read.**

`.github/workflows/backup.yml` runs nightly in a **private** repository. Secrets:

| Secret | Value |
| --- | --- |
| `BACKUP_DATABASE_URL` | Session pooler, user `mymoney_backup.<project-ref>`, ending `?sslmode=verify-full&sslrootcert=/tmp/supabase-ca.crt` |
| `SUPABASE_CA_CERT` | Contents of the certificate |
| `AGE_RECIPIENT` | The public key |
| `RCLONE_CONF`, `RCLONE_REMOTES` | rclone configuration and two targets, e.g. `drive:mymoney cloud:mymoney` |

Run it once by hand (Actions, "Run workflow") and confirm files arrive. Also run a backup before every
migration. Retention is 7 daily, 4 weekly and 12 monthly.

Restore (never into an existing database; needs PostgreSQL 17 client tools and `age`):

```bash
infra/backup/restore.sh mymoney-<date>.tar.age mymoney.key postgresql://postgres:postgres@127.0.0.1:5432/postgres mymoney_restored
```

Do this drill monthly.

## Not yet verified

- `prisma migrate deploy` itself: the engine could not be downloaded where this was built. The SQL was
  applied to PostgreSQL 17 directly.
- Anything against a real Supabase project, the GitHub Actions workflow and rclone uploads.
- `docker-compose.yml`.

## Known gaps

- No password change or reset.
- Balances may go negative; reconciliation arrives in Milestone 3.
- Login limits are per network address; configure the trusted proxy when hosting is chosen.
- Expired sessions are not cleaned up.
