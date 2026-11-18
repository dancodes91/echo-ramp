import { config } from '../../config/index.js';
import type { EmailProvider } from '../contracts/email.provider.js';
import { ResendEmailProvider } from './resend-email.adapter.js';

let cached: EmailProvider | null | undefined;

/** Null when EMAIL_PROVIDER is none. Startup checks guarantee the rest of the config. */
export function emailProvider(): EmailProvider | null {
  if (cached !== undefined) return cached;
  cached = config.EMAIL_PROVIDER === 'resend'
    ? new ResendEmailProvider({
        apiKey: config.RESEND_API_KEY ?? '',
        from: config.EMAIL_FROM ?? '',
        baseUrl: config.RESEND_API_BASE_URL,
      })
    : null;
  return cached;
}
