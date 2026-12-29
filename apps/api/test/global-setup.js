// Creates a fresh, disposable database for the integration tests. Local servers only.
const { Client } = require('pg');
const fs = require('node:fs');
const path = require('node:path');

module.exports = async () => {
  const admin = new URL(process.env.TEST_ADMIN_DATABASE_URL ?? 'postgresql://postgres:postgres@127.0.0.1:5432/postgres');
  if (!['127.0.0.1', 'localhost'].includes(admin.hostname)) throw new Error('Tests only run against a local database');

  const run = async (url, statements) => {
    const client = new Client({ connectionString: url.toString() });
    await client.connect();
    try { for (const sql of statements) await client.query(sql); } finally { await client.end(); }
  };
  await run(admin, ['DROP DATABASE IF EXISTS mymoney_test WITH (FORCE)', 'CREATE DATABASE mymoney_test']);

  const db = new URL(admin);
  db.pathname = '/mymoney_test';
  const root = path.join(__dirname, '..');
  const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
  const migrations = fs.readdirSync(path.join(root, 'prisma/migrations'), { withFileTypes: true })
    .filter((d) => d.isDirectory()).map((d) => d.name).sort();
  await run(db, [
    ...migrations.map((m) => read(`prisma/migrations/${m}/migration.sql`)),
    read('../../infra/db/roles.sql'),
    read('../../infra/db/grants.sql'),
  ]);

  // The API connects with the restricted runtime role, so the grants are tested too.
  process.env.TEST_OWNER_URL = db.toString();
  const app = new URL(db);
  app.searchParams.set('options', '-c role=mymoney_app');
  process.env.TEST_APP_URL = app.toString();
};
