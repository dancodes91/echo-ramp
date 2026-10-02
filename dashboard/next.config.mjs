import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(fileURLToPath(import.meta.url));

const apiBase = (process.env.NEXT_PUBLIC_API_BASE || 'http://127.0.0.1:3000').replace(/\/$/, '');
const widgetBase = (process.env.NEXT_PUBLIC_WIDGET_BASE || 'http://127.0.0.1:5173').replace(
  /\/$/,
  '',
);

/**
 * Privy-required hosts from their CSP guide, plus Echo API / widget origins.
 * Next.js still needs 'unsafe-inline' / 'unsafe-eval' on script-src until we
 * ship nonces. Documented in docs/integrations/privy-security.md.
 */
const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline' 'unsafe-eval' https://challenges.cloudflare.com",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
  'child-src https://auth.privy.io https://verify.walletconnect.com https://verify.walletconnect.org',
  `frame-src blob: https://auth.privy.io https://verify.walletconnect.com https://verify.walletconnect.org https://challenges.cloudflare.com ${widgetBase}`,
  [
    "connect-src 'self'",
    apiBase,
    widgetBase,
    'https://auth.privy.io',
    'https://api.privy.io',
    'wss://relay.walletconnect.com',
    'wss://relay.walletconnect.org',
    'wss://www.walletconnect.com',
    'wss://www.walletconnect.org',
    'https://pulse.walletconnect.org',
    'https://api.web3modal.org',
    'https://explorer-api.walletconnect.com',
    'https://explorer-api.walletconnect.org',
    'https://*.rpc.privy.systems',
  ].join(' '),
  "worker-src 'self' blob:",
  "manifest-src 'self'",
].join('; ');

/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  transpilePackages: ['@palisadeinc/identity-sdk', '@privy-io/react-auth'],
  outputFileTracingRoot: resolve(root),
  async headers() {
    return [
      {
        source: '/:path*',
        headers: [{ key: 'Content-Security-Policy', value: CONTENT_SECURITY_POLICY }],
      },
    ];
  },
};

export default nextConfig;
