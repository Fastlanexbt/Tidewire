// Runs solidity-coverage (which needs SOLIDITY_COVERAGE=true with hardhat-viem), then fails
// unless TidewireRouter.sol has 100% line, statement, function and branch coverage.
const { spawnSync } = require('node:child_process');
const path = require('node:path');

const run = spawnSync('pnpm exec hardhat coverage', {
  stdio: 'inherit',
  shell: true,
  cwd: path.resolve(__dirname, '..'),
  env: { ...process.env, SOLIDITY_COVERAGE: 'true' },
});
if (run.status !== 0) process.exit(run.status ?? 1);

require('./assert-coverage.cjs');
