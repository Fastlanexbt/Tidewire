// Stub for root scripts that belong to a later milestone.
// Usage: node scripts/not-available.mjs <milestone> <script-name>
const [milestone = '?', script = 'this script'] = process.argv.slice(2);
console.error(`"pnpm ${script}" is not available yet: it arrives in milestone ${milestone}.`);
process.exit(1);
