# MyMoney OS (Milestones 1 to 7)

Backend: NestJS 11, Prisma 7.10, PostgreSQL 17. App: Expo SDK 58, Android.

## Updating an existing install

Works from any earlier milestone. `npm run migrate` applies whatever is missing.

1. If backups are set up, take one **before** extracting the new zip (run the workflow by hand).
2. Extract the zip over your folder, then `npm install` and `npm run build`.
3. `npm run migrate`
4. Run `infra/db/grants.sql` again, as `postgres`, in Supabase's SQL Editor. Without this the new
   screens and the backup fail with "permission denied".
5. Restart the API, commit and push (so the nightly backup uses the new files), and rebuild the APK.

Milestones 5 to 7 add native code, so the app must be rebuilt. Investment, receivable and payable
accounts you already made appear in the new lists. Older backups can
still be restored with the new `restore.sh`.

## How planning items are treated

- **Bills and salary:** nothing posts until you confirm it. Reversing the entry makes the date due again.
- **Available to spend:** liquid money, minus bills, committee installments and dated debts due before
  your next salary (or in the next 30 days), minus your reserve. Do not enter one debt both as a
  recurring bill and with a due date, or it counts twice.
- **Investments:** money put in is principal. Valuations change net worth on the home screen but are
  never posted to the ledger, so monthly reports stay at cost. After a withdrawal, enter a new value.
- **Committees:** assumes one share with fixed installments. Installments before your payout are owed to
  you; after it, the rest are your debt. A payout below or above the total of all installments is
  recorded as a fee or gain on the payout date. Use two committees if you hold two shares.
- **People:** lending and borrowing are never income or expense. A gift is an ordinary expense.

## Importing old statements

In the app: **Accounts**, then **Import a statement**. CSV, `.xlsx` and text PDFs work; scanned PDFs and old
`.xls` files do not. Try one short statement first, and take a backup before a large import.

1. Choose the account and file. Check which columns are the date, description and amounts.
2. Set the opening balance: the balance at the end of the day before your first imported line. The app
   suggests it when the file has a running balance. Lines on or before that day are never imported.
3. Review. Choose categories; nothing is saved until you press **Save**.
4. For money moved between your own accounts, choose the other account instead of a category. When you
   import the other account's statement, that line then shows as already entered.
5. Press **Compare with statement balance**.

Importing the same or an overlapping statement again skips lines already saved. **Undo this import**
reverses what it posted. A line you typed by hand within two days, with the same amount, is offered as a
match; check these, because two real payments can look alike.

## Automation

Matching bank and wallet alerts post automatically. The **Review inbox** is only for alerts that cannot be
read safely, come from an unknown app, or have no usable account mapping, plus receipt scans and assistant
proposals. Nothing in the Review inbox posts until you confirm it.

- **Payment notifications:** in **Automation**, open Android settings and allow notification access. A
  sideloaded app may show this greyed out: open the app's info page, then the menu, then
  "Allow restricted settings". After a bank or wallet app sends a message mentioning money, switch that
  app on and choose its account. Codes, PINs and passwords are dropped and long numbers are masked.
- **Instant background posting:** after sign-in, the app gives its notification listener an opaque device
  token (only a hash is stored on the server; logout and refresh-token reuse revoke it). The listener posts
  allowed alerts straight to the API over HTTPS, even when the app is closed. If the phone is offline or
  the server fails, alerts wait encrypted on the phone and are retried in the background with WorkManager
  when the connection returns.
- **How alerts are posted:** a valid incoming credit becomes **Income** and a valid outgoing debit becomes
  **Expense**, with the sender, recipient or merchant saved as counterparty. Categories follow your recent
  choices and keyword rules, then **Uncategorized** (the entry still posts). Two alerts for the same
  amount in opposite directions on your own accounts within five minutes become one **Transfer**, and the
  earlier Income or Expense is reversed and replaced. A self-transfer alert naming another of your
  accounts does the same directly. Repeated alerts are ignored using the bank reference or source, amount,
  direction and minute.
- **SMS:** the app requests no SMS permission. If your bank only sends SMS, you can switch on your Messages
  app; its money messages are then read the same way (the sender is kept apart for duplicate checks).
- **Receipts:** scan from the inbox. Text is read on the phone (Latin letters only, not Urdu); the photo is
  deleted afterwards and is not stored with the entry. A total is filled in only when it is labelled.
- **Reminders:** switch on in Automation. They are refreshed when you open the app.
- The inbox also points out likely monthly bills, transfers recorded as two entries, and identical entries.

## AI assistant (optional, off by default)

Add to `apps/api/.env` and restart the API.

```env
AI_PROVIDER=anthropic
AI_API_KEY=your-key-from-the-Claude-Console
AI_MODEL=claude-sonnet-5-6
```

Use `AI_MODEL=claude-haiku-5-5` for a cheaper model. This is billed by usage, separately from any chat
subscription. To keep data on your computer, run a local model with an OpenAI-style endpoint and set
`AI_PROVIDER=openai`, `AI_BASE_URL` and `AI_MODEL`; the model must support tool calling.

- With a cloud provider, the records needed to answer a question (balances, descriptions, names) are sent
  to that provider.
- The assistant reads through fixed server functions. It cannot change the ledger; it can only put a
  proposed entry in the review inbox.
- Money figures in an answer that are not found in the data it read are listed under the answer. This
  catches invented numbers, not a correct number used in the wrong sentence.

## Checking your money (monthly)

1. Open an account, then **Check against a statement**. Enter the statement or counted cash balance and its date.
2. If it does not match, tick off the listed entries against the statement and add what is missing.
3. Only if you cannot find the cause, record an adjustment. It stays visible in reports.
4. Open **Reports**, then **Check my books**.

## Android app

### 1. Give the phone an HTTPS address for your API

Start the API (`npm start`), then use one of:

- **Quick test:** `cloudflared tunnel --url http://localhost:3000`. It prints an `https://...trycloudflare.com`
  address that is public and changes on every restart, so use a strong password.
- **Stable and private:** install Tailscale on the computer and phone, then `tailscale serve --bg 3000`.

The app works only while your computer and API are running. Offline, new entries wait on the phone.
Background notification posting needs an `https://` server address; in local development without HTTPS,
the app falls back to sending alerts while it is open.

### 2. Build the APK (Expo EAS, needs a free Expo account)

```bash
git init && git add -A && git commit -m "MyMoney OS"   # skip if already a repository
cd apps/mobile
npx eas-cli@latest login
npx eas-cli@latest init
npx eas-cli@latest build -p android --profile preview
```

Open the link it prints on your phone, download the APK and allow installing from that source. Let EAS
create the signing key, and back it up with `npx eas-cli@latest credentials`: updates must use the same key.

### 3. First use

Sign in with the server address and your owner login. Set each account's opening balance from
**Accounts**, then add entries with **+**. If the server address changes, sign out and sign in again.

To run it without building an APK, `npm run start -w @mymoney/mobile` and open it in Expo Go.

## Backend setup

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
npm run test:mobile          # app: types and logic, no database needed
npm run db:up
npm run test:api             # backend
```

Tests drop and recreate a local database named `mymoney_test`. They refuse remote servers.

## API

All routes are under `/v1`. Except login, refresh and health, send `Authorization: Bearer <accessToken>`.
A native device token from `POST /auth/device-token` is accepted only on `POST /suggestions/notifications`,
never on other routes. Posting routes (marked *) also need an `Idempotency-Key` header: a new random value
per intended entry, reused only when retrying that same entry. Amounts are strings, e.g. `"1500.50"`.

| Route | Purpose |
| --- | --- |
| `POST /auth/login`, `/auth/refresh`, `/auth/logout` | Session |
| `POST /auth/device-token` | Issue an opaque notification-capture token tied to the session |
| `GET`, `POST /accounts`; `PATCH /accounts/:id` | Accounts, including investment, receivable, payable |
| `GET /accounts/summary` | Assets, liabilities, net worth, liquid assets |
| `GET /reports/monthly?month=YYYY-MM` | Savings, categories, net worth change, money in and out per account |
| `GET /reports/net-worth?months=12` | Net worth at each month end |
| `GET /reports/overview`; `PUT /settings/reserve` | Available to spend, obligations, market net worth |
| `/budgets` | Monthly limits and copying them forward |
| `/recurring`, `/recurring/:id/record` *, `/skip` | Bills, salary, regular transfers |
| `/investments`, `/:id/contribute` *, `/redeem` *, `/income` *, `PUT /:id/valuations` | Investments |
| `/committees`, `/:id/installments` *, `/:id/payout` * | Committees |
| `/people`, `/people/:id/actions` * | Lending and borrowing |
| `/imports`, `PUT /:id/mapping`, `PATCH /:id/rows`, `/:id/confirm`, `/:id/undo` | Statement imports |
| `/suggestions`, `/notifications`, `/receipt`, `/:id/confirm` *, `/:id/reject` | Auto-post alerts, review inbox, receipts |
| `GET /reports/insights`, `GET /automation/hints`, `POST /automation/merge-transfer` * | Insights and hints |
| `GET /assistant/status`, `POST /assistant/messages` | Assistant |
| `GET /reports/validation` | Checks that the books add up, plus warnings |
| `GET`, `POST /reconciliations` | Compare a statement balance (`accountId`, `asOf`, `statementBalance`) |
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

- The Android capture, encrypted queue, WorkManager retry and scanning code has not been built into an APK.
  Earlier native parts were checked with stand-ins; the new Keystore, OkHttp and WorkManager code has not
  been compiled here. If the EAS build fails, send the log.
- Reading real NayaPay, UBL Digital, Habib Metro or EasyPaisa notifications (including SMS), background
  delivery with the app closed, and real receipts.
- The integration tests for auto-posting, self-transfer pairing, duplicate suppression and device tokens
  are written but have not been run where no local PostgreSQL was available.
- The assistant with a real AI service; tests use a scripted stand-in.

- Imports with real UBL, Habib Metro or EasyPaisa statements. PDF reading in particular was tested only
  with simple generated files.
- Picking a file on a phone.

- `prisma migrate deploy` itself: the engine could not be downloaded where this was built. The SQL was
  applied to PostgreSQL 17 directly.
- Anything against a real Supabase project, the GitHub Actions workflow and rclone uploads.
- `docker-compose.yml`.

## Known gaps

- The app has not been run on a phone or emulator, and no APK has been built from it yet.
- Not in the app yet: payment method, attachments, renaming categories, a date picker (dates are typed).

- No password change or reset.
- Balances may go negative; "Check my books" warns about it.
- Planning actions need a connection; only ordinary entries are queued offline.
- Receipt photos and other attachments are not stored.
- Bills, committees, investments and people cannot be deleted, and a bill's account or schedule cannot be
  edited: pause it and add a new one.
- No report export yet.
- Login limits are per network address; configure the trusted proxy when hosting is chosen.
- Expired sessions are not cleaned up.
