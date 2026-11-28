// FOR THE FOUNDER TO RUN against the production database (tidewire_prod). Claude Code never runs this (CLAUDE.md):
//
//   node scripts/migrate-prod.mjs            what is applied and what is pending (read-only: prisma migrate status)
//   node scripts/migrate-prod.mjs --apply    apply the pending migrations (prisma migrate deploy; NEVER migrate dev / db push)
//   node scripts/migrate-prod.mjs --verify   read-only checks: every migration applied, the ledger triggers exist, no demo data
//
// The connection string comes from PROD_DATABASE_URL in the git-ignored .env.mainnet at the repo root, read here in this
// process and handed to Prisma as DATABASE_URL. It is never printed: Prisma's own output is redacted, and only the database
// NAME is shown. Use the DIRECT Neon connection string (not the "-pooler" one) for this: migrations take a session lock.
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { parseEnv } from 'node:util';

const root = path.resolve(import.meta.dirname, '..');
const dbPackage = path.join(root, 'packages', 'db');
const mode = process.argv.includes('--apply')
  ? 'apply'
  : process.argv.includes('--verify')
    ? 'verify'
    : 'status';

const readEnvFile = (name) => {
  const file = path.join(root, name);
  return existsSync(file) ? parseEnv(readFileSync(file, 'utf8')) : {};
};
const identity = (url) => {
  try {
    const u = new URL(url);
    return `${u.host.toLowerCase()}${u.pathname}`;
  } catch {
    return url;
  }
};
const redact = (text) =>
  text
    .replace(/postgres(ql)?:\/\/\S+/gi, '<database-url>')
    .replace(/[a-z0-9.-]*\.neon\.tech/gi, '<neon-host>');
const stop = (message) => {
  console.error(`Refusing: ${message}`);
  process.exit(1);
};

const url = readEnvFile('.env.mainnet').PROD_DATABASE_URL;
if (!url) stop('PROD_DATABASE_URL is not set in .env.mainnet.');
let dbName = '';
try {
  dbName = new URL(url).pathname.replace(/^\//, '');
} catch {
  stop('PROD_DATABASE_URL is not a valid URL.');
}
if (!/prod/i.test(dbName))
  stop(
    `the database name "${dbName}" does not say "prod": check you are not pointing at the dev or test database.`,
  );
if (/-pooler\./i.test(new URL(url).host) && mode === 'apply') {
  stop('use the DIRECT Neon connection string (without "-pooler") for migrations.');
}
const dotEnv = readEnvFile('.env');
for (const other of [dotEnv.DATABASE_URL, dotEnv.TEST_DATABASE_URL]) {
  if (other && identity(other) === identity(url))
    stop('PROD_DATABASE_URL points at the dev or test database.');
}
console.log(`Production database: "${dbName}" (connection string not shown). Mode: ${mode}.\n`);

if (mode === 'status' || mode === 'apply') {
  const command = mode === 'apply' ? 'prisma migrate deploy' : 'prisma migrate status';
  const result = spawnSync(`pnpm exec ${command}`, {
    shell: true,
    cwd: dbPackage,
    encoding: 'utf8',
    env: { ...process.env, DATABASE_URL: url, NODE_ENV: 'production' },
    maxBuffer: 64 * 1024 * 1024,
  });
  if (result.stdout) process.stdout.write(redact(result.stdout));
  if (result.stderr) process.stderr.write(redact(result.stderr));
  process.exit(result.status ?? 1);
}

// --verify: read-only.
const { PrismaClient } = createRequire(path.join(dbPackage, 'package.json'))('@prisma/client');
const db = new PrismaClient({ datasourceUrl: url });
let failed = false;
const check = (ok, what, detail = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${what}${detail ? `  (${detail})` : ''}`);
  if (!ok) failed = true;
};
try {
  const folders = readdirSync(path.join(dbPackage, 'prisma', 'migrations'), { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => d.name);
  const applied = await db.$queryRawUnsafe(
    'select migration_name, finished_at, rolled_back_at from "_prisma_migrations"',
  );
  const done = new Set(
    applied.filter((m) => m.finished_at && !m.rolled_back_at).map((m) => m.migration_name),
  );
  const missing = folders.filter((f) => !done.has(f));
  check(
    missing.length === 0,
    `all ${folders.length} migrations are applied`,
    missing.length ? `missing: ${missing.join(', ')}` : '',
  );

  const triggers = (
    await db.$queryRawUnsafe('select tgname from pg_trigger where not tgisinternal')
  ).map((t) => t.tgname);
  for (const name of [
    'ledger_entry_immutable',
    'ledger_tx_immutable',
    'audit_immutable',
    'payment_event_immutable',
    'ledger_balanced_check',
    'payment_quoted_amount_immutable',
  ]) {
    check(triggers.includes(name), `the database enforces "${name}"`);
  }
  const tables = (
    await db.$queryRawUnsafe(
      `select table_name from information_schema.tables where table_schema = 'public'`,
    )
  ).map((t) => t.table_name);
  for (const table of ['SyncLock', 'SyncRun', 'ChainCursor', 'IndexerHealth', 'LedgerEntry']) {
    check(tables.includes(table), `table ${table} exists`);
  }
  const demo = await db.$queryRawUnsafe(
    `select count(*)::int as n from "User" where email like '%@tidewire.test'`,
  );
  check(demo[0].n === 0, 'no demo or seed accounts (@tidewire.test)', `${demo[0].n} found`);
  const users = await db.$queryRawUnsafe('select count(*)::int as n from "User"');
  console.log(
    `INFO  ${users[0].n} user(s) in total (a fresh production database has none until the first sign-up).`,
  );
} catch (error) {
  console.error(redact(String(error?.message ?? error)).slice(0, 400));
  failed = true;
} finally {
  await db.$disconnect();
}
process.exit(failed ? 1 : 0);
