import path from 'node:path';
import { loadEnvConfig } from '@next/env';
import type { NextConfig } from 'next';

// `next dev|build|start` run with the app folder as the working directory, so the monorepo
// root (where the shared .env lives) is two levels up. Variables already set in the real
// environment win over the file.
loadEnvConfig(path.resolve(process.cwd(), '../..'));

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
