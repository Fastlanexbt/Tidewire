// Runs a command with the repo-root .env loaded (variables already set in the real environment win).
//
//   node scripts/with-root-env.cjs prisma migrate deploy            -> against DATABASE_URL (dev)
//   node scripts/with-root-env.cjs --test-db prisma migrate deploy  -> against TEST_DATABASE_URL
//
//   node scripts/with-root-env.cjs --cwd=../core tsx src/x.ts       -> run from another folder
//
// --test-db points DATABASE_URL at TEST_DATABASE_URL, and REFUSES to run when NODE_ENV=production, when
// TEST_DATABASE_URL is missing, or when it is the same database as DATABASE_URL.
// The child's output is printed with connection strings and Neon host names redacted.
const { existsSync, readFileSync } = require('node:fs');
const { spawnSync } = require('node:child_process');
const path = require('node:path');
const { parseEnv } = require('node:util');

function findRepoRoot(from) {
  let dir = path.resolve(from);
  for (;;) {
    if (existsSync(path.join(dir, 'pnpm-workspace.yaml'))) return dir;
    const parent = path.dirname(dir);
    if (parent === dir) return null;
    dir = parent;
  }
}

const root = findRepoRoot(__dirname);
const envFile = root && path.join(root, '.env');
if (envFile && existsSync(envFile)) {
  for (const [key, value] of Object.entries(parseEnv(readFileSync(envFile, 'utf8')))) {
    if (process.env[key] === undefined) process.env[key] = value;
  }
}

const identity = (url) => {
  try {
    const u = new URL(url);
    return `${u.host.toLowerCase()}${u.pathname}`;
  } catch {
    return url;
  }
};

const args = process.argv.slice(2);
const testMode = args[0] === '--test-db';
if (testMode) args.shift();
// --cwd=<dir>: run the command from another folder (relative to where this script was started).
// The default is the db package, which is where `prisma` looks for the schema.
let workDir = path.resolve(__dirname, '..');
if (args[0] && args[0].startsWith('--cwd='))
  workDir = path.resolve(process.cwd(), args.shift().slice('--cwd='.length));

const env = { ...process.env };
if (testMode) {
  const test = env.TEST_DATABASE_URL;
  const dev = env.DATABASE_URL;
  if (env.NODE_ENV === 'production') {
    console.error('Refusing: NODE_ENV=production.');
    process.exit(1);
  }
  if (!test) {
    console.error('Refusing: TEST_DATABASE_URL is not set.');
    process.exit(1);
  }
  if (dev && identity(dev) === identity(test)) {
    console.error('Refusing: TEST_DATABASE_URL points at the same database as DATABASE_URL.');
    process.exit(1);
  }
  env.DATABASE_URL = test;
}

const redact = (text) =>
  text
    .replace(/postgres(ql)?:\/\/\S+/gi, '<database-url>')
    .replace(/[a-z0-9.-]*\.neon\.tech/gi, '<neon-host>');

const result = spawnSync(args.join(' '), {
  shell: true,
  encoding: 'utf8',
  cwd: workDir,
  env,
  maxBuffer: 64 * 1024 * 1024,
});
if (result.stdout) process.stdout.write(redact(result.stdout));
if (result.stderr) process.stderr.write(redact(result.stderr));
process.exit(result.status ?? 1);
