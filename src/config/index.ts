import 'dotenv/config';
import { z } from 'zod';

const CAIP2_PATTERN = /^eip155:\d+$/;

const caip2 = z.string().regex(CAIP2_PATTERN, 'Must be a CAIP-2 EVM chain id, e.g. eip155:8453');

function splitList(value: string): string[] {
  return value
    .split(',')
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0);
}

const caip2List = z.string().transform((value, ctx) => {
  const entries = splitList(value);
  for (const entry of entries) {
    if (!CAIP2_PATTERN.test(entry)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: `Invalid CAIP-2 chain id: ${entry}`,
      });
    }
  }
  return entries;
});

/** Kept in step with `ProviderId` in the adapter contracts. */
const PROVIDER_IDS = [
  'privy',
  'honeycoin',
  'avenia',
  'onmeta',
  'lydiam',
  'bcb',
  'plaid_us',
  'sumsub',
  'n3xt',
] as const;

const providerList = z.string().transform((value, ctx) => {
  const entries = splitList(value).map((entry) => entry.toLowerCase());
  for (const entry of entries) {
    if (!PROVIDER_IDS.includes(entry as (typeof PROVIDER_IDS)[number])) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: `Unknown provider: ${entry}. Expected one of ${PROVIDER_IDS.join(', ')}`,
      });
    }
  }
  return entries as (typeof PROVIDER_IDS)[number][];
});

const n3xtCredentialSetSchema = z.object({
  clientId: z.string().min(1),
  clientSecret: z.string().min(1),
});

function parseN3xtCredentialSets(
  value: string | undefined,
  ctx: z.RefinementCtx,
): Record<string, { clientId: string; clientSecret: string }> {
  if (!value) {
    return {};
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(value) as unknown;
  } catch {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'N3XT_CREDENTIAL_SETS must be JSON' });
    return {};
  }
  const record = z.record(z.string().regex(/^[a-z][a-z0-9_]{0,31}$/), n3xtCredentialSetSchema).safeParse(parsed);
  if (!record.success) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: 'N3XT_CREDENTIAL_SETS must map an alias to clientId and clientSecret',
    });
    return {};
  }
  return record.data;
}

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(3000),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace']).default('info'),

  DATABASE_URL: z.string().url().or(z.string().startsWith('postgresql://')),
  REDIS_URL: z.string().url().or(z.string().startsWith('redis://')).default('redis://localhost:6379'),

  HMAC_SECRET_SALT: z.string().min(1),
  JWT_SECRET: z.string().min(1).optional(),
  /**
   * Optional dedicated key-encryption key for integrator API secrets at rest.
   * When unset, secrets are enveloped with HMAC_SECRET_SALT.
   */
  INTEGRATOR_SECRET_KEK: z.string().min(16).optional(),

  DEV_SKIP_HMAC: z
    .enum(['true', 'false'])
    .default('false')
    .transform((v) => v === 'true'),

  /** stub = in-process fakes (default test); sandbox/live = call partner APIs when creds set */
  ADAPTER_MODE: z.enum(['stub', 'sandbox', 'live']).default('stub'),
  SCREENING_TIMEOUT_MS: z.coerce.number().int().min(100).max(60_000).default(5_000),
  /** Subject clearance validity and ongoing rescreen interval. */
  SCREENING_CURRENT_TTL_MS: z.coerce.number().int().min(1_000).default(86_400_000),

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
  /** Per-webhook secret from Sumsub's Webhook manager. Separate from the API secret key. */
  SUMSUB_WEBHOOK_SECRET: z.string().optional(),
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

  /** Global inbound Fastify limiter. */
  RATE_LIMIT_MAX: z.coerce.number().int().positive().default(200),
  RATE_LIMIT_WINDOW: z.string().min(1).default('1 minute'),
  /** Per-session Client API limiter. */
  CLIENT_RATE_LIMIT_MAX: z.coerce.number().int().positive().default(60),

  CIRCUIT_FAILURE_THRESHOLD: z.coerce.number().int().min(1).max(100).default(5),
  CIRCUIT_OPEN_MS: z.coerce.number().int().positive().default(30_000),
  PROVIDER_RATE_LIMIT_MAX: z.coerce.number().int().positive().default(30),
  PROVIDER_RATE_LIMIT_WINDOW_MS: z.coerce.number().int().positive().default(10_000),

  RAIL_RECONCILE_INTERVAL_MS: z.coerce.number().int().positive().default(60_000),
  RAIL_RECONCILE_BATCH: z.coerce.number().int().min(1).max(500).default(50),

  /**
   * Operator API key for `/v1/admin/*`. Required in production (min 32 chars).
   * This is not MFA and must never be exposed as NEXT_PUBLIC_*.
   */
  ADMIN_API_KEY: z.string().min(32).optional(),

  // ─── Chains ────────────────────────────────────────────────────────────────

  /**
   * CAIP-2 ids of the chains switched on here, most preferred first. Validated
   * against the chain registry at startup rather than in this schema, which
   * cannot import the registry without a cycle.
   */
  ENABLED_CHAINS: caip2List.default('eip155:8453'),
  /** Chain used when the client expresses no preference. Must be enabled. */
  PRIMARY_CHAIN: caip2.default('eip155:8453'),

  BASE_RPC_URL: z.string().url().optional(),
  ETHEREUM_RPC_URL: z.string().url().optional(),
  POLYGON_RPC_URL: z.string().url().optional(),
  BASE_SEPOLIA_RPC_URL: z.string().url().optional(),
  ETHEREUM_SEPOLIA_RPC_URL: z.string().url().optional(),
  POLYGON_AMOY_RPC_URL: z.string().url().optional(),
  /**
   * Chain for Safe treasury and trade multisigs. Ethereum Sepolia is the
   * development default. Mainnet ids are refused again at startup.
   */
  SAFE_CHAIN: caip2.default('eip155:11155111'),
  /**
   * Optional Safe Transaction Service key. Signatures are stored here first.
   * Publishing is attempted only when this is set; there is no fallback service.
   */
  SAFE_TX_SERVICE_API_KEY: z.string().min(1).optional(),
  /** Short-lived because monitor/webhook events invalidate it immediately. */
  EVM_BALANCE_CACHE_TTL_MS: z.coerce.number().int().min(1_000).max(60_000).default(10_000),
  EVM_CONFIRMATION_POLL_DELAY_MS: z.coerce.number().int().min(1_000).max(300_000).default(12_000),
  EVM_CONFIRMATION_MAX_POLLS: z.coerce.number().int().min(1).max(1_000).default(120),

  // ─── Provider enablement ───────────────────────────────────────────────────

  /**
   * Providers this deployment offers. Outside stub mode, every provider listed
   * here must have its credentials present or the process refuses to start
   * (rule 6) — an enabled-but-keyless provider must never fall back to a stub.
   */
  ENABLED_PROVIDERS: providerList.default(''),

  // ─── Privy ─────────────────────────────────────────────────────────────────

  PRIVY_API_BASE_URL: z.string().url().default('https://api.privy.io'),
  PRIVY_APP_ID: z.string().min(1).optional(),
  PRIVY_APP_SECRET: z.string().min(1).optional(),
  /**
   * ES256 SPKI public key from the Privy dashboard, used to verify user access
   * tokens offline. Without it we would have to call Privy on every request.
   */
  PRIVY_VERIFICATION_KEY: z.string().min(1).optional(),
  /** P-256 authorization key (`wallet-auth:` prefixed) for app-owned signing. */
  PRIVY_AUTHORIZATION_KEY: z.string().min(1).optional(),
  PRIVY_WEBHOOK_SECRET: z.string().min(1).optional(),
  /**
   * Bridge environment for KYC/KYB. Defaults to sandbox unless ADAPTER_MODE
   * is live — never silently target production from local or sandbox.
   */
  PRIVY_BRIDGE_ENVIRONMENT: z.enum(['sandbox', 'production']).optional(),
  /**
   * Deprecated compatibility-only setting. Production organization ownership
   * is always provisioned from the business's linked Privy administrators.
   */
  PRIVY_DEFAULT_KEY_QUORUM_ID: z.string().min(1).optional(),
  /** Comma-separated Bridge endorsements. `base` unlocks Base USDC rails. */
  PRIVY_KYC_ENDORSEMENTS: z.string().min(1).default('base'),
  /**
   * Privy Earn vault ids copied from the dashboard after a fee wrapper is
   * deployed. Empty means listVaults returns nothing outside stub mode.
   */
  PRIVY_EARN_VAULT_IDS: z.string().default('').transform((value) => splitList(value)),
  /**
   * Cross-chain swap/transfer developer fee cap in basis points. `0` omits
   * `fee_configuration` so we never invent a fee Privy has not enabled.
   */
  PRIVY_DEVELOPER_FEE_BPS: z.coerce.number().int().min(0).max(10_000).default(0),

  /** Integrator that owns users who log in through Privy on the Echo platform. */
  PLATFORM_INTEGRATOR_ID: z.string().uuid().optional(),
  PLATFORM_TOKEN_TTL_SECS: z.coerce.number().int().min(300).max(86_400).default(3_600),

  // ─── Honeycoin (Africa) ────────────────────────────────────────────────────

  HONEYCOIN_API_BASE_URL: z.string().url().default('https://api-v2.honeycoin.app'),
  HONEYCOIN_CRYPTO_BASE_URL: z.string().url().default('https://crypto.honeycoin.app'),
  HONEYCOIN_API_KEY: z.string().min(1).optional(),
  HONEYCOIN_PUBLIC_KEY: z.string().min(1).optional(),
  /** Honeycoin compares this as a plain string, so it is a shared secret only. */
  HONEYCOIN_WEBHOOK_SECRET: z.string().min(1).optional(),

  // ─── Avenia (LATAM) ────────────────────────────────────────────────────────

  AVENIA_API_BASE_URL: z.string().url().default('https://api.sandbox.avenia.io:10952'),
  AVENIA_API_KEY: z.string().min(1).optional(),
  /** RSA private key used to sign request headers. */
  AVENIA_API_PRIVATE_KEY: z.string().min(1).optional(),
  /**
   * EIP-2612 permit spender. Avenia has not published the puller address or
   * domain; this is the flag to set once support confirms it. Off-ramp tickets
   * still accept a client-supplied permit if this is unset.
   */
  AVENIA_PERMIT_SPENDER: z.string().regex(/^0x[a-fA-F0-9]{40}$/).optional(),
  /** USDC EIP-712 domain name. Unset until Avenia documents it — do not invent. */
  AVENIA_PERMIT_DOMAIN_NAME: z.string().min(1).optional(),
  /** USDC EIP-712 domain version. Unset until Avenia documents it — do not invent. */
  AVENIA_PERMIT_DOMAIN_VERSION: z.string().min(1).optional(),

  // ─── OnMeta (India) ────────────────────────────────────────────────────────

  ONMETA_API_BASE_URL: z.string().url().default('https://stg.api.onmeta.in'),
  ONMETA_API_KEY: z.string().min(1).optional(),
  /** Signs the trusted-issuance login. Must never reach the browser. */
  ONMETA_API_SECRET: z.string().min(1).optional(),
  ONMETA_WEBHOOK_SECRET: z.string().min(1).optional(),
  /** Standalone KYC widget origin. Defaults from the API host (stg vs prod). */
  ONMETA_KYC_WIDGET_BASE_URL: z.string().url().optional(),

  // ─── Trade document storage ────────────────────────────────────────────────

  /**
   * Where trade document bytes are kept. `none` refuses uploads instead of
   * pretending to store them. `local` writes to disk for development only and
   * is refused outside stub mode.
   */
  DOCUMENT_STORAGE_PROVIDER: z.enum(['none', 'local', 's3']).default('none'),
  DOCUMENT_MAX_BYTES: z.coerce.number().int().min(1).max(100 * 1024 * 1024).default(8 * 1024 * 1024),
  /** Lifetime of one presigned upload or download URL. */
  DOCUMENT_URL_TTL_SECS: z.coerce.number().int().min(60).max(3_600).default(300),
  DOCUMENT_STORAGE_LOCAL_DIR: z.string().min(1).default('.data/documents'),
  /** API origin the browser uses to reach the local storage route, e.g. http://localhost:3000. */
  DOCUMENT_STORAGE_LOCAL_PUBLIC_URL: z.string().url().optional(),
  S3_DOCUMENTS_BUCKET: z.string().regex(/^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/).optional(),
  S3_REGION: z.string().regex(/^[a-z]{2}(-[a-z]+)+-\d$/).optional(),
  S3_ACCESS_KEY_ID: z.string().min(1).optional(),
  S3_SECRET_ACCESS_KEY: z.string().min(1).optional(),
  /** Only for temporary credentials. */
  S3_SESSION_TOKEN: z.string().min(1).optional(),

  // ─── Transactional email ───────────────────────────────────────────────────

  /** `none` sends nothing and the invitation link is shown to the inviter instead. */
  EMAIL_PROVIDER: z.enum(['none', 'resend']).default('none'),
  RESEND_API_KEY: z.string().min(1).optional(),
  RESEND_API_BASE_URL: z.string().url().default('https://api.resend.com'),
  /** Verified sender, e.g. `Rheza <invitations@example.com>`. */
  EMAIL_FROM: z.string().min(3).optional(),
  /** Dashboard origin used in links inside emails, e.g. https://app.example.com. */
  PLATFORM_APP_URL: z.string().url().optional(),

  // ─── N3XT (US business payments) ───────────────────────────────────────────

  /**
   * Which N3XT host to call. Unset until an operator chooses one. Production
   * is refused unless ADAPTER_MODE is live, and money movement is refused there.
   */
  N3XT_ENVIRONMENT: z.enum(['beta', 'omega', 'production']).optional(),
  /**
   * Alias → client credentials. The secret stays in the environment. Postgres
   * stores the alias only.
   */
  N3XT_CREDENTIAL_SETS: z
    .string()
    .optional()
    .transform((value, ctx) => parseN3xtCredentialSets(value, ctx)),
  /** Beta and omega only. Startup refuses this when N3XT_ENVIRONMENT is production. */
  N3XT_MONEY_MOVEMENT_ENABLED: z
    .enum(['true', 'false'])
    .default('false')
    .transform((value) => value === 'true'),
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
