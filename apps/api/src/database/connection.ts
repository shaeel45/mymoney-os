import { readFileSync } from 'node:fs';

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '::1', '[::1]']);

/** Builds the pg pool settings. A remote database is only reachable with a verified TLS certificate. */
export function databaseConfig(env: NodeJS.ProcessEnv) {
  if (!env.DATABASE_URL) throw new Error('DATABASE_URL is not set');
  const url = new URL(env.DATABASE_URL);
  const local = LOCAL_HOSTS.has(url.hostname);
  if (!local && !env.DATABASE_CA_CERT) {
    throw new Error('DATABASE_CA_CERT is required for a remote database');
  }
  // URL ssl parameters would override the explicit settings below, so drop them.
  for (const key of ['sslmode', 'sslrootcert', 'sslcert', 'sslaccept', 'schema']) url.searchParams.delete(key);
  return {
    connectionString: url.toString(),
    max: 5,
    ssl: env.DATABASE_CA_CERT
      ? { ca: readFileSync(env.DATABASE_CA_CERT, 'utf8'), rejectUnauthorized: true }
      : undefined,
  };
}
