import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../generated/prisma/client';
import { databaseConfig } from '../database/connection';
import { hashPassword } from '../auth/password';
import { DEFAULT_ACCOUNTS, DEFAULT_CATEGORIES } from './defaults';

async function main() {
  const email = process.env.OWNER_EMAIL?.trim().toLowerCase();
  const password = process.env.OWNER_PASSWORD;
  if (!email || !password || password.length < 12) {
    throw new Error('Set OWNER_EMAIL and OWNER_PASSWORD (at least 12 characters)');
  }
  const db = new PrismaClient({ adapter: new PrismaPg(databaseConfig(process.env)) });
  try {
    if (await db.user.count()) throw new Error('An owner already exists');
    const passwordHash = await hashPassword(password);
    await db.$transaction(async (tx) => {
      await tx.user.create({ data: { email, passwordHash } });
      for (const a of DEFAULT_ACCOUNTS) await tx.ledgerAccount.create({ data: { ...a, type: 'ASSET' } });
      for (const [type, names] of Object.entries(DEFAULT_CATEGORIES)) {
        for (const name of names) {
          await tx.ledgerAccount.create({ data: { name, type: type as 'INCOME' | 'EXPENSE', kind: 'CATEGORY' } });
        }
      }
    }, { timeout: 30000 });
    console.log('Owner, default accounts and categories created.');
  } finally {
    await db.$disconnect();
  }
}

main().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
