/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Palisade Identity clientId (issued after domain onboarding with Ripple). */
  readonly VITE_PALISADE_CLIENT_ID?: string;
  /** SANDBOX (default) | PRODUCTION | DEVELOPMENT */
  readonly VITE_PALISADE_ENVIRONMENT?: 'SANDBOX' | 'PRODUCTION' | 'DEVELOPMENT';
  /** XRPL WebSocket for autofill / account_info / account_lines. */
  readonly VITE_XRPL_WS_URL?: string;
  /** testnet (default) | mainnet | devnet */
  readonly VITE_XRPL_NETWORK?: 'testnet' | 'mainnet' | 'devnet';
  /** RLUSD currency (hex preferred). */
  readonly VITE_RLUSD_CURRENCY?: string;
  /** RLUSD issuer classic address. */
  readonly VITE_RLUSD_ISSUER?: string;
  /** Testnet faucet URL for funding Palisade addresses (destination only). */
  readonly VITE_XRPL_FAUCET_URL?: string;
  /** Enable faucet funding UI (never on mainnet). */
  readonly VITE_XRPL_FAUCET_ENABLED?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
