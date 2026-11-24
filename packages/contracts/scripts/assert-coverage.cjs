// Reads coverage.json (written by solidity-coverage, Istanbul format) and fails unless
// contracts/TidewireRouter.sol is at 100% for lines, statements, functions and branches.
const fs = require('node:fs');
const path = require('node:path');

const file = path.resolve(__dirname, '..', 'coverage.json');
if (!fs.existsSync(file)) {
  console.error('coverage.json not found: run `pnpm contracts:coverage` first.');
  process.exit(1);
}
const data = JSON.parse(fs.readFileSync(file, 'utf8'));

const pct = (covered, total) => (total === 0 ? 100 : (covered / total) * 100);
const countHits = (obj) => {
  const values = Object.values(obj);
  return { covered: values.filter((n) => n > 0).length, total: values.length };
};
const countBranches = (b) => {
  let covered = 0;
  let total = 0;
  for (const arms of Object.values(b)) {
    total += arms.length;
    covered += arms.filter((n) => n > 0).length;
  }
  return { covered, total };
};

const target = 'TidewireRouter.sol';
const entry = Object.entries(data).find(([p]) =>
  p.replace(/\\/g, '/').endsWith(`contracts/${target}`),
);
if (!entry) {
  console.error(`No coverage entry found for ${target}.`);
  process.exit(1);
}
const [, cov] = entry;

const rows = {
  lines: countHits(cov.l ?? {}),
  statements: countHits(cov.s ?? {}),
  functions: countHits(cov.f ?? {}),
  branches: countBranches(cov.b ?? {}),
};

console.log(`\nCoverage gate for ${target}`);
let failed = false;
for (const [name, { covered, total }] of Object.entries(rows)) {
  const p = pct(covered, total);
  const ok = covered === total;
  if (!ok) failed = true;
  console.log(
    `  ${name.padEnd(11)} ${String(covered).padStart(3)}/${String(total).padEnd(3)} ${p.toFixed(2).padStart(7)}%  ${ok ? 'OK' : 'BELOW 100%'}`,
  );
}
if (failed) {
  console.error('\nTidewireRouter.sol must have 100% line and branch coverage.');
  process.exit(1);
}
console.log('  -> 100% on every metric.');
