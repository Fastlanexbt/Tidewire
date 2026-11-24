import { getPrisma } from '@tidewire/db/system';
import { assertSeedAllowed, seedDevData } from './seed';

/**
 * `pnpm db:seed`: local development data for the DATABASE_URL database. Refuses to run when NODE_ENV=production.
 * Safe to run twice: when the dev users already exist it does nothing. The connection string is never printed.
 */
async function main(): Promise<void> {
  assertSeedAllowed(process.env);
  const db = getPrisma();
  try {
    const existing = await db.user.findUnique({ where: { email: 'owner@tidewire.test' } });
    if (existing) {
      console.log('Seed data already present (owner@tidewire.test exists): nothing to do.');
      return;
    }
    const s = await seedDevData(db);
    console.log(`Seeded organization "Acme Studio" (${s.organizationId}).`);
    console.log(
      `  users: owner@tidewire.test (OWNER), finance@tidewire.test (FINANCE), admin@tidewire.test (PLATFORM_ADMIN)`,
    );
    console.log(
      `  ${s.customers} customers, ${s.recipients} recipients, ${Object.keys(s.invoices).length} invoices (DRAFT, SENT, OVERDUE, PAID), ${s.paymentLinks} payment links`,
    );
    console.log('  No passwords yet: sign-in arrives with Better Auth in M3.');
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
