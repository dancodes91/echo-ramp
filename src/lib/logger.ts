/**
 * Shared pino logger with production-safe redaction (rule 18).
 *
 * Fastify and the worker both use this so request logs, job logs, and audit
 * diagnostics never print tokens, secrets, or KYC document payloads.
 */
import pino, { type LoggerOptions } from 'pino';

import { config } from '../config/index.js';
import { redactInvitationUrl } from './invitation-log.js';

/** Paths pino should replace before writing a line. */
export const PINO_REDACT_PATHS = [
  'req.headers.authorization',
  'req.headers.Authorization',
  'req.headers.cookie',
  'req.headers.Cookie',
  'req.headers["x-api-key"]',
  'req.headers["X-Api-Key"]',
  'req.headers["x-admin-key"]',
  'req.headers["X-Admin-Key"]',
  'req.headers["x-signature"]',
  'req.headers["X-Signature"]',
  'req.headers["x-webhook-signature"]',
  'req.headers["svix-signature"]',
  'req.headers["x-onmeta-signature"]',
  '*.authorization',
  '*.access_token',
  '*.refresh_token',
  '*.id_token',
  '*.apiKey',
  '*.api_key',
  '*.apiSecret',
  '*.api_secret',
  '*.privateKey',
  '*.private_key',
  '*.seed',
  '*.seedPhrase',
  '*.seed_phrase',
  '*.webhookSecret',
  '*.webhook_secret',
  '*.password',
  '*.totp',
  '*.aadhaar',
  '*.pan',
  '*.document',
  '*.documents',
  '*.kyc',
  '*.rawSnapshot',
  '*.raw_snapshot',
  '*.invitation_token',
  '*.invitationToken',
  '*.tokenHash',
  '*.token_hash',
] as const;

export const pinoRedact: LoggerOptions['redact'] = {
  paths: [...PINO_REDACT_PATHS],
  censor: '[redacted]',
};

export const loggerOptions: LoggerOptions = {
  level: config.LOG_LEVEL,
  redact: pinoRedact,
  serializers: {
    req(request) {
      const incoming = request as {
        method?: string;
        url?: string;
        headers?: { 'accept-version'?: string };
        host?: string;
        ip?: string;
        socket?: { remotePort?: number };
      };
      return {
        method: incoming.method,
        url: redactInvitationUrl(incoming.url ?? ''),
        version: incoming.headers?.['accept-version'],
        host: incoming.host,
        remoteAddress: incoming.ip,
        remotePort: incoming.socket?.remotePort,
      };
    },
  },
};

export const logger = pino(loggerOptions);
