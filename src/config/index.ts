import 'dotenv/config';
import { z } from 'zod';

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(3000),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace']).default('info'),

  DATABASE_URL: z.string().url().or(z.string().startsWith('postgresql://')),
  REDIS_URL: z.string().url().or(z.string().startsWith('redis://')).default('redis://localhost:6379'),

  HMAC_SECRET_SALT: z.string().min(1),
  JWT_SECRET: z.string().min(1).optional(),

  /** Cognito User Pool for native /platform magic-link login. Optional in stub/local. */
  COGNITO_USER_POOL_ID: z.string().min(1).optional(),
  COGNITO_CLIENT_ID: z.string().min(1).optional(),
  COGNITO_REGION: z.string().min(1).default('eu-west-1'),
  /**
   * Integrator that owns first-party native platform users.
   * Defaults to Dev Integrator when unset (local/stub).
   */
  ECHO_PLATFORM_INTEGRATOR_ID: z.string().uuid().optional(),

  DEV_SKIP_HMAC: z
    .enum(['true', 'false'])
    .default('false')
    .transform((v) => v === 'true'),

  /** stub = in-process fakes (default test); sandbox/live = call partner APIs when creds set */
  ADAPTER_MODE: z.enum(['stub', 'sandbox', 'live']).default('stub'),

  FIAT_PROVIDER: z.enum(['bcb']).default('bcb'),

  /** Ramp/FX via Lydiam programme (ripple_otc/openfx only if behind Lydiam — TBC). */
  ROUTING_PROVIDER: z.enum(['lydiam', 'ripple_otc', 'openfx']).default('lydiam'),

  BCB_BASE_URL: z.string().url().default('https://api.uat.bcb.group'),
  BCB_CLIENT_ID: z.string().optional(),
  BCB_CLIENT_SECRET: z.string().optional(),
  BCB_ACCOUNT_ID: z.string().optional(),
  BCB_WEBHOOK_SECRET: z.string().optional(),
  DEV_SKIP_BCB_WEBHOOK_SIG: z
    .enum(['true', 'false'])
    .default('false')
    .transform((v) => v === 'true'),
  BCB_VA_POLL_MAX_ATTEMPTS: z.coerce.number().int().min(1).max(30).default(10),
  BCB_VA_POLL_INTERVAL_MS: z.coerce.number().int().min(500).max(30_000).default(2_000),

  LYDIAM_API_BASE_URL: z.string().url().optional(),
  LYDIAM_API_KEY: z.string().optional(),
  LYDIAM_WEBHOOK_SECRET: z.string().optional(),
  DEV_SKIP_LYDIAM_WEBHOOK_SIG: z
    .enum(['true', 'false'])
    .default('false')
    .transform((v) => v === 'true'),

  /** XRPL network for RLUSD payments + verification. */
  XRPL_NETWORK: z.enum(['testnet', 'mainnet', 'devnet']).default('testnet'),
  /** HTTP JSON-RPC endpoint used by the backend monitor (`tx` method). */
  XRPL_RPC_URL: z.string().url().optional(),
  /** WebSocket endpoint used by the widget for autofill / account queries. */
  XRPL_WS_URL: z.string().url().optional(),
  /** RLUSD currency code (hex 160-bit or ASCII). Defaults to official hex. */
  RLUSD_CURRENCY: z.string().min(3).optional(),
  /** RLUSD issuer classic address. Required on mainnet; defaults to testnet issuer. */
  RLUSD_ISSUER: z.string().min(25).optional(),
  /** Valid classic address used as stub programme deposit in ADAPTER_MODE=stub. */
  XRPL_STUB_PROGRAMME_DEPOSIT_ADDRESS: z.string().min(25).optional(),
  /** Allow testnet faucet funding of Palisade addresses (never on mainnet). */
  XRPL_FAUCET_ENABLED: z
    .enum(['true', 'false'])
    .default('false')
    .transform((v) => v === 'true'),
  XRPL_FAUCET_URL: z.string().url().optional(),

  SUMSUB_APP_TOKEN: z.string().optional(),
  SUMSUB_SECRET_KEY: z.string().optional(),
  SUMSUB_BASE_URL: z.string().url().default('https://api.sumsub.com'),
  SUMSUB_LEVEL_BASIC: z.string().default('basic-kyc-level'),
  SUMSUB_LEVEL_ADVANCED: z.string().default('advanced-kyc-level'),
  SUMSUB_LEVEL_KYB: z.string().default('basic-kyb-level'),
  /** Isle of Man registry/document path is unconfirmed with Sumsub; default off. */
  KYB_ALLOW_ISLE_OF_MAN: z
    .enum(['true', 'false'])
    .default('false')
    .transform((v) => v === 'true'),
  SUMSUB_TOKEN_TTL_SECS: z.coerce.number().int().positive().default(600),
  DEV_SKIP_SUMSUB_WEBHOOK_SIG: z
    .enum(['true', 'false'])
    .default('false')
    .transform((v) => v === 'true'),
  PLAID_CLIENT_ID: z.string().optional(),
  PLAID_SECRET: z.string().optional(),
  PLAID_ENV: z.enum(['sandbox', 'production']).default('sandbox'),
  PLAID_WEBHOOK_VERIFICATION_KEY: z.string().optional(),
  DEV_SKIP_PLAID_WEBHOOK_SIG: z
    .enum(['true', 'false'])
    .default('false')
    .transform((v) => v === 'true'),
  TRUELAYER_CLIENT_ID: z.string().optional(),
  TRUELAYER_CLIENT_SECRET: z.string().optional(),

  RELAX_STATE_GUARDS: z
    .enum(['true', 'false'])
    .default('false')
    .transform((v) => v === 'true'),

  QUEUE_ENABLED: z
    .enum(['true', 'false'])
    .default('true')
    .transform((v) => v === 'true'),

  /** Max poll attempts for provider order-status reconciliation when QUEUE_ENABLED. */
  ORDER_STATUS_MAX_ATTEMPTS: z.coerce.number().int().min(1).max(100).default(30),
  /** Delay between order-status poll jobs (ms). */
  ORDER_STATUS_POLL_DELAY_MS: z.coerce.number().int().positive().default(10_000),

  WEBHOOK_MAX_ATTEMPTS: z.coerce.number().int().min(1).max(20).default(6),
  WEBHOOK_BACKOFF_BASE_MS: z.coerce.number().int().positive().default(60_000),
  WEBHOOK_DELIVERY_TIMEOUT_MS: z.coerce.number().int().positive().default(15_000),
});

export type Config = z.infer<typeof envSchema> & { JWT_SECRET: string };

function loadConfig(): Config {
  // dotenv loads blank lines like `LYDIAM_API_KEY=` as empty strings; treat them as unset
  const env = Object.fromEntries(Object.entries(process.env).filter(([, value]) => value !== ''));
  const parsed = envSchema.safeParse(env);

  if (!parsed.success) {
    const formatted = parsed.error.issues
      .map((issue) => `  ${issue.path.join('.')}: ${issue.message}`)
      .join('\n');
    throw new Error(`Invalid environment configuration:\n${formatted}`);
  }

  const config = parsed.data;

  return {
    ...config,
    JWT_SECRET: config.JWT_SECRET ?? config.HMAC_SECRET_SALT,
  };
}

export const config = loadConfig();
