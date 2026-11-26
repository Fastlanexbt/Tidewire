import { getPrisma } from '@tidewire/db/system';
import { hashPassword } from 'better-auth/crypto';
import {
  assertSeedAllowed,
  ensureSeedCredentials,
  ensureSeedIndividual,
  SEED_PASSWORD,
  seedDevData,
} from './seed';

/**
 * `pnpm db:seed`: local development data for the DATABASE_URL database. Refuses to run when NODE_ENV=production.
 * Safe to run twice: when the dev users already exist it only tops up what an older seed lacked (the Individual
 * user and the sign-in credentials). Passwords are hashed by Better Auth itself. The connection string is never
 * printed.
 */
async function main(): Promise<void> {
  assertSeedAllowed(process.env);
  const db = getPrisma();
  try {
    const existing = await db.user.findUnique({ where: { email: 'owner@tidewire.test' } });
    if (existing) {
      const individual = await db.user.findUnique({ where: { email: 'individual@tidewire.test' } });
      if (!individual) await ensureSeedIndividual(db);
      const topped = await ensureSeedCredentials(db, hashPassword);
      console.log(
        `Seed data already present (owner@tidewire.test exists)${!individual ? '; added the Individual user' : ''}${topped > 0 ? `; added sign-in credentials for ${topped} user(s)` : ''}.`,
      );
      return;
    }
    const s = await seedDevData(db, { hashPassword });
    console.log(`Seeded organization "Acme Studio" (${s.organizationId}).`);
    console.log(
      '  users: owner@tidewire.test (OWNER), finance@tidewire.test (FINANCE), admin@tidewire.test (PLATFORM_ADMIN), individual@tidewire.test (Individual, @' +
        s.individual.handle +
        ')',
    );
    console.log(
      `  ${s.customers} customers, ${s.recipients} recipients, ${Object.keys(s.invoices).length} invoices (DRAFT, SENT, OVERDUE, PAID), ${s.paymentLinks} payment links`,
    );
    console.log(`  Dev password for every seeded user: ${SEED_PASSWORD}`);
  } finally {
    await db.$disconnect();
  }
}

main().catch((error: unknown) => {
  // Print the message only (a Prisma error can embed connection details).
  const message = error instanceof Error ? error.message : String(error);
  console.error(`Seed failed: ${message.replace(/postgres(ql)?:\/\/\S+/g, '<url>')}`);
  process.exitCode = 1;
});
