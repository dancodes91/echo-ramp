/**
 * Thin wrapper around @palisadeinc/identity-sdk for the Echo Ramp widget.
 *
 * Palisade Embedded Wallets is client-side only (passkey + MPC). Echo never
 * holds keys; the user must approve each transaction via passkey.
 *
 * Requires VITE_PALISADE_CLIENT_ID (issued by Ripple after domain onboarding).
 */
import {
  PalisadeIdentitySDK,
  type Config,
  type Environment,
  type ErrorInfo,
  type Locale,
  type TransactionApprovedData,
  type TransactionFailedData,
  type Wallet,
} from '@palisadeinc/identity-sdk';

import { palisadePublicEnv } from './env';
import { resolvePalisadeBranding } from './branding';

export type {
  ErrorInfo,
  PalisadeIdentitySDK,
  TransactionApprovedData,
  TransactionFailedData,
  Wallet,
};

export {
  DEFAULT_LOCALE,
  DEFAULT_PASSKEY_NAME,
  resolvePalisadeBranding,
  type PalisadeBranding,
} from './branding';

const PALISADE_ENVIRONMENTS = ['SANDBOX', 'PRODUCTION', 'DEVELOPMENT'] as const;

export type PalisadeEnvironment = (typeof PALISADE_ENVIRONMENTS)[number];

export interface CreatePalisadeOptions {
  clientId?: string;
  environment?: PalisadeEnvironment;
  iconUrl?: string;
  logoUrl?: string;
  logoAlt?: string;
  passkeyName?: string;
  locale?: Locale;
  autoconnect?: boolean;
  isConnectEnabled?: boolean;
  isCreateEnabled?: boolean;
}

function resolveClientId(explicit?: string): string {
  const clientId = explicit ?? palisadePublicEnv('VITE_PALISADE_CLIENT_ID') ?? '';
  if (!clientId) {
    throw new Error(
      'Palisade clientId missing. Set VITE_PALISADE_CLIENT_ID or pass clientId after Ripple domain onboarding.',
    );
  }
  return clientId;
}

function resolveEnvironment(explicit?: PalisadeEnvironment): Environment {
  const raw =
    explicit ??
    (palisadePublicEnv('VITE_PALISADE_ENVIRONMENT') as PalisadeEnvironment | undefined) ??
    'SANDBOX';
  const value = PALISADE_ENVIRONMENTS.includes(raw) ? raw : 'SANDBOX';
  // The published bundle exports only the SDK class: its Environment enum is
  // declared in the .d.ts but absent at runtime, so importing it as a value
  // breaks the build. The enum members are these same strings.
  return value as unknown as Environment;
}

export function isPalisadeConfigured(): boolean {
  return Boolean(palisadePublicEnv('VITE_PALISADE_CLIENT_ID'));
}

/** Create a configured Palisade Identity SDK instance (singleton-friendly). */
export function createPalisadeSdk(options: CreatePalisadeOptions = {}): PalisadeIdentitySDK {
  const branding = resolvePalisadeBranding({
    iconUrl: options.iconUrl,
    logoUrl: options.logoUrl,
    logoAlt: options.logoAlt,
    passkeyName: options.passkeyName,
    locale: options.locale,
    autoconnect: options.autoconnect,
    isConnectEnabled: options.isConnectEnabled,
    isCreateEnabled: options.isCreateEnabled,
  });

  const config: Config = {
    clientId: resolveClientId(options.clientId),
    environment: resolveEnvironment(options.environment),
    iconUrl: branding.iconUrl,
    logoUrl: branding.logoUrl,
    logoAlt: branding.logoAlt,
    passkeyName: branding.passkeyName,
    locale: branding.locale,
    options: {
      autoconnect: branding.autoconnect,
      isConnectEnabled: branding.isConnectEnabled,
      isCreateEnabled: branding.isCreateEnabled,
    },
  };

  // PalisadeIdentitySDK is a process-wide singleton: a second `new` returns the
  // first instance and ignores later configs. Do NOT null `instance` to force a
  // rebuild — each construct registers a permanent window "message" listener, and
  // orphaned listeners race on CONNECTED (cookie delete / getWallet → PAL.ERROR.103).
  // Branding/config changes need a full page reload.
  return new PalisadeIdentitySDK(config);
}

/**
 * Open the create/connect wallet flow and resolve with the connected wallet.
 * Rejects on disconnect/error before a successful connect.
 */
export function connectWallet(sdk: PalisadeIdentitySDK): Promise<Wallet> {
  return new Promise((resolve, reject) => {
    const cleanup = () => {
      sdk.off('connected');
      sdk.off('disconnected');
      sdk.off('error');
    };

    sdk.on('connected', (wallet) => {
      cleanup();
      resolve(wallet);
    });

    sdk.on('disconnected', () => {
      cleanup();
      reject(new Error('Palisade wallet disconnected before connection completed'));
    });

    sdk.on('error', (error: ErrorInfo) => {
      cleanup();
      reject(new Error(`[${error.code}] ${error.title}: ${error.description}`));
    });

    sdk.connect();
  });
}

/**
 * Prompt the user to passkey-approve an encoded transaction and resolve with
 * the signed payload. Prefer submitTransaction in the widget — Palisade also
 * broadcasts — unless Echo must assemble/broadcast the signed blob itself.
 */
export function signTransaction(
  sdk: PalisadeIdentitySDK,
  encodedTransaction: string,
): Promise<TransactionApprovedData> {
  return awaitTransactionApproval(sdk, () => sdk.signTransaction(encodedTransaction));
}

/**
 * Prompt the user to passkey-approve and let Palisade submit the transaction.
 * Preferred for off-ramp RLUSD Payments (Ripple guidance).
 *
 * NOTE: Do not call this helper while usePalisadeWallet / PalisadeWalletProvider
 * owns listeners — SDK off(event) removes every listener for that event. Prefer
 * provider.submitEncodedTransaction instead.
 */
export function submitTransaction(
  sdk: PalisadeIdentitySDK,
  encodedTransaction: string,
): Promise<TransactionApprovedData> {
  return awaitTransactionApproval(sdk, () => sdk.submitTransaction(encodedTransaction));
}

function awaitTransactionApproval(
  sdk: PalisadeIdentitySDK,
  start: () => Promise<void>,
): Promise<TransactionApprovedData> {
  return new Promise((resolve, reject) => {
    const cleanup = () => {
      sdk.off('transaction-approved');
      sdk.off('transaction-rejected');
      sdk.off('transaction-failed');
      sdk.off('error');
    };

    sdk.on('transaction-approved', (data) => {
      cleanup();
      resolve(data);
    });

    sdk.on('transaction-rejected', () => {
      cleanup();
      reject(new Error('User rejected the transaction'));
    });

    sdk.on('transaction-failed', (data: TransactionFailedData) => {
      cleanup();
      reject(
        new Error(
          `Transaction failed (${data.transactionStatus}): ${data.reasons.join(', ')}`,
        ),
      );
    });

    sdk.on('error', (error: ErrorInfo) => {
      cleanup();
      reject(new Error(`[${error.code}] ${error.title}: ${error.description}`));
    });

    void start().catch((err) => {
      cleanup();
      reject(err instanceof Error ? err : new Error(String(err)));
    });
  });
}
