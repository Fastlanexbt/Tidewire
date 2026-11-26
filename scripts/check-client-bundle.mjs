// Scans the BUILT browser bundle (apps/web/.next/static) for things that must never ship to a browser
// (SECURITY_AND_COMPLIANCE.md §6 "no secrets in the client bundle", ACCOUNT_TYPES.md §4.1 "test wallet code must
// not ship"). Run after `next build`. Exit code 1 and a list of findings on failure; it never prints a secret's value.
//
//   node scripts/check-client-bundle.mjs
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { parseEnv } from 'node:util';

const root = path.resolve(import.meta.dirname, '..');
const staticDir = path.join(root, 'apps', 'web', '.next', 'static');

if (!existsSync(staticDir)) {
  console.error(`No build found at ${path.relative(root, staticDir)}. Run \`pnpm build\` first.`);
  process.exit(2);
}

/** Names of server-only environment variables. They may appear in server code, never in the browser. */
const SECRET_NAMES = [
  'DATABASE_URL',
  'TEST_DATABASE_URL',
  'BETTER_AUTH_SECRET',
  'DATA_ENCRYPTION_KEY',
  'GAS_DRIP_PRIVATE_KEY',
  'RESEND_API_KEY',
  'UPSTASH_REDIS_REST_TOKEN',
  'DEPLOYER_PRIVATE_KEY',
];

/** Strings that only server or dev code contains. */
const FORBIDDEN = [
  { label: 'a database connection string', re: /postgres(ql)?:\/\/[^"'\s]+@/ },
  { label: 'the Prisma client', re: /PrismaClient/ },
  { label: 'the dev test wallet flag', re: /DEV_TEST_WALLET/ },
  // Hardhat account #0 (a PUBLIC dev key): proves no test-wallet code was bundled.
  {
    label: 'the Hardhat test private key',
    re: /0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80/i,
  },
  { label: 'a Better Auth server secret reference', re: /BETTER_AUTH_SECRET/ },
];

function files(dir) {
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    return statSync(full).isDirectory()
      ? files(full)
      : /\.(js|css|html|json|map)$/.test(name)
        ? [full]
        : [];
  });
}

// The real secret VALUES from .env, if present (so a leaked value is caught even when its name is not).
const secretValues = [];
const envFile = path.join(root, '.env');
if (existsSync(envFile)) {
  const env = parseEnv(readFileSync(envFile, 'utf8'));
  for (const name of SECRET_NAMES)
    if (env[name] && env[name].length >= 12) secretValues.push({ name, value: env[name] });
}

/**
 * Better Auth's client bundle includes its own lazy env accessor, `get BETTER_AUTH_SECRET(){return l("BETTER_AUTH_SECRET")}`.
 * It only names the variable and returns undefined in a browser (there is no process.env), so it is not a leak. This
 * EXACT shape is ignored; any other mention of a secret name, and any secret VALUE, still fails the check.
 */
const LIBRARY_ENV_ACCESSOR =
  /get (BETTER_AUTH_SECRET|BETTER_AUTH_TELEMETRY(?:_ID)?|AUTH_SECRET)\(\)\{return \w+\("\1"\)\}/g;

const findings = [];
const list = files(staticDir);
for (const file of list) {
  const text = readFileSync(file, 'utf8').replace(LIBRARY_ENV_ACCESSOR, '');
  const rel = path.relative(root, file).split(path.sep).join('/');
  for (const name of SECRET_NAMES) {
    if (text.includes(name)) findings.push(`${rel}: mentions the server variable ${name}`);
  }
  for (const f of FORBIDDEN) if (f.re.test(text)) findings.push(`${rel}: contains ${f.label}`);
  for (const s of secretValues)
    if (text.includes(s.value))
      findings.push(`${rel}: contains the VALUE of ${s.name} (not shown)`);
}

if (findings.length > 0) {
  console.error(
    `Client bundle check FAILED (${findings.length} finding${findings.length === 1 ? '' : 's'}):`,
  );
  for (const f of [...new Set(findings)]) console.error(`  - ${f}`);
  process.exit(1);
}
console.log(
  `Client bundle check passed: ${list.length} files scanned, ${SECRET_NAMES.length} secret names, ${secretValues.length} secret values from .env, ${FORBIDDEN.length} forbidden patterns. Nothing found.`,
);
