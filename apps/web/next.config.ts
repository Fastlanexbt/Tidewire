import path from 'node:path';
import { loadEnvConfig } from '@next/env';
import type { NextConfig } from 'next';

// `next dev|build|start` run with the app folder as the working directory, so the monorepo
// root (where the shared .env lives) is two levels up. Variables already set in the real
// environment win over the file.
//
// `forceReload: true` is essential: Next has ALREADY called loadEnvConfig for apps/web (which has no .env) before
// it reads this file, and @next/env caches that first result, so without it this call would load nothing and the
// server would boot with an empty environment.
loadEnvConfig(
  path.resolve(process.cwd(), '../..'),
  process.env.NODE_ENV !== 'production',
  console,
  true,
);

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  // Lint runs once from the repo root (`pnpm lint`, and in CI), not again inside `next build`.
  eslint: { ignoreDuringBuilds: true },
  // Workspace packages are consumed as TypeScript source.
  transpilePackages: [
    '@tidewire/config',
    '@tidewire/core',
    '@tidewire/db',
    '@tidewire/chain',
    '@tidewire/email',
  ],
};

export default nextConfig;
