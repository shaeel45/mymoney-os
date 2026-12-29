import { defineConfig } from 'prisma/config';

// Load .env for CLI commands; the file is optional in CI, where variables are already set.
try { process.loadEnvFile(); } catch { /* no .env file */ }

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: { path: 'prisma/migrations' },
  // Owner connection, used only for migrations.
  datasource: { url: process.env.MIGRATION_DATABASE_URL ?? '' },
});
