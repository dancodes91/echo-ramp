import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(fileURLToPath(import.meta.url));

/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  transpilePackages: ['@palisadeinc/identity-sdk', 'amazon-cognito-passwordless-auth'],
  // Isolate tracing from the monorepo root lockfile.
  outputFileTracingRoot: resolve(root),
};

export default nextConfig;
