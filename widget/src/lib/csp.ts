export function widgetCsp(input: {
  frameAncestors?: string;
  apiOrigins?: string;
}): string {
  const ancestors = input.frameAncestors?.trim() || "'self' http://127.0.0.1:3001 http://localhost:3001";
  const api = input.apiOrigins?.trim() || 'http://localhost:3000 http://127.0.0.1:3000 https://api.echo.im';
  return [
    "default-src 'self'",
    "script-src 'self' 'unsafe-inline' 'unsafe-eval' https://challenges.cloudflare.com",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self' data:",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    `frame-ancestors ${ancestors}`,
    'child-src https://auth.privy.io https://verify.walletconnect.com https://verify.walletconnect.org',
    'frame-src https://auth.privy.io https://*.privy.io https://verify.walletconnect.com https://verify.walletconnect.org https://challenges.cloudflare.com',
    `connect-src 'self' ${api} https://auth.privy.io https://api.privy.io https://*.rpc.privy.systems wss://relay.walletconnect.com wss://relay.walletconnect.org wss://www.walletlink.org https://explorer-api.walletconnect.com`,
    "worker-src 'self' blob:",
  ].join('; ');
}
