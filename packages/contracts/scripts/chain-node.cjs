// Starts the local Hardhat node (chain 31337) that mines every ~1 s as well as on every
// transaction, so the indexer's CONFIRMATIONS=3 path behaves like production.
const { spawn } = require('node:child_process');
const path = require('node:path');

const child = spawn('pnpm exec hardhat node', {
  stdio: 'inherit',
  shell: true,
  cwd: path.resolve(__dirname, '..'),
  env: {
    ...process.env,
    TIDEWIRE_MINING_INTERVAL_MS: process.env.TIDEWIRE_MINING_INTERVAL_MS ?? '1000',
  },
});

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => child.kill(signal));
}
child.on('exit', (code) => process.exit(code ?? 0));
