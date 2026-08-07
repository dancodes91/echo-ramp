/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Palisade Identity clientId (issued after domain onboarding with Ripple). */
  readonly VITE_PALISADE_CLIENT_ID?: string;
  /** SANDBOX (default) | PRODUCTION | DEVELOPMENT */
  readonly VITE_PALISADE_ENVIRONMENT?: 'SANDBOX' | 'PRODUCTION' | 'DEVELOPMENT';
  /** Optional override for Palisade X-Origin (must match the allowlisted widget origin). */
  readonly VITE_PALISADE_ORIGIN?: string;
  /** Absolute or widget-relative logo URL for the Identity SDK popup (400×50). */
  readonly VITE_PALISADE_LOGO_URL?: string;
  /** Absolute or widget-relative icon URL for the Identity SDK popup (40×40). */
  readonly VITE_PALISADE_ICON_URL?: string;
  /** Alt text when logoUrl is set. */
  readonly VITE_PALISADE_LOGO_ALT?: string;
  /** Passkey display name at create time (default: Echo Ramp). */
  readonly VITE_PALISADE_PASSKEY_NAME?: string;
  /** Enable create-wallet flow in the hosted popup (default true). */
  readonly VITE_PALISADE_CREATE_ENABLED?: string;
  /** Enable returning-user sign-in flow (default true). */
  readonly VITE_PALISADE_CONNECT_ENABLED?: string;
  /** Skip connection step inside create flow (default false). */
  readonly VITE_PALISADE_AUTOCONNECT?: string;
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
