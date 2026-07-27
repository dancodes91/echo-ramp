/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Palisade Identity clientId (issued after domain onboarding with Ripple). */
  readonly VITE_PALISADE_CLIENT_ID?: string;
  /** SANDBOX (default) | PRODUCTION | DEVELOPMENT */
  readonly VITE_PALISADE_ENVIRONMENT?: 'SANDBOX' | 'PRODUCTION' | 'DEVELOPMENT';
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
