/**
 * Authoritative XRPL / RLUSD network settings used by payment instructions
 * and on-chain verification. Fail-closed on mainnet unless issuer is set.
 */

import { config } from '../config/index.js';

/** Official hex currency code for RLUSD (ASCII "RLUSD" padded to 160 bits). */
export const RLUSD_CURRENCY_HEX = '524C555344000000000000000000000000000000';

/** Official RLUSD issuer on XRPL Testnet (Altnet). */
export const RLUSD_ISSUER_TESTNET = 'rQhWct2fv4Vc4KRjRgMrxa8xPN9Zx9iLKV';

/** Official RLUSD issuer on XRPL Mainnet — confirm before production use. */
export const RLUSD_ISSUER_MAINNET = 'rMxCKbEDwqr76QuheSUMdEGf4B9xJ8m5De';

/**
 * Valid classic address used as the stub programme deposit destination when
 * ADAPTER_MODE=stub so Payment encoding / autofill can run end-to-end.
 * Override with XRPL_STUB_PROGRAMME_DEPOSIT_ADDRESS.
 */
export const DEFAULT_STUB_PROGRAMME_DEPOSIT = 'rPT1Sjq2YGrBMTttX4GZHjKu9dyfzbpAYe';

export type XrplNetwork = 'testnet' | 'mainnet' | 'devnet';

export interface RlusdNetworkConfig {
  network: XrplNetwork;
  rpcUrl: string | null;
  wsUrl: string;
  currency: string;
  issuer: string;
  stubProgrammeDepositAddress: string;
  faucetEnabled: boolean;
  faucetUrl: string | null;
}

const DEFAULT_WS: Record<XrplNetwork, string> = {
  testnet: 'wss://s.altnet.rippletest.net:51233',
  mainnet: 'wss://xrplcluster.com',
  devnet: 'wss://s.devnet.rippletest.net:51233',
};

const DEFAULT_FAUCET: Record<XrplNetwork, string | null> = {
  testnet: 'https://faucet.altnet.rippletest.net/accounts',
  mainnet: null,
  devnet: 'https://faucet.devnet.rippletest.net/accounts',
};

export function resolveRlusdNetworkConfig(): RlusdNetworkConfig {
  const network = (config.XRPL_NETWORK ?? 'testnet') as XrplNetwork;
  const currency = config.RLUSD_CURRENCY?.trim() || RLUSD_CURRENCY_HEX;
  const issuer =
    config.RLUSD_ISSUER?.trim() ||
    (network === 'mainnet' ? '' : RLUSD_ISSUER_TESTNET);

  if (network === 'mainnet' && !issuer) {
    throw new Error(
      'RLUSD_ISSUER is required when XRPL_NETWORK=mainnet. Set the official mainnet issuer explicitly.',
    );
  }

  if (!issuer) {
    throw new Error('RLUSD_ISSUER is not configured for the selected XRPL network.');
  }

  const faucetEnabled =
    config.XRPL_FAUCET_ENABLED === true && network !== 'mainnet';

  return {
    network,
    rpcUrl: config.XRPL_RPC_URL ?? null,
    wsUrl: config.XRPL_WS_URL?.trim() || DEFAULT_WS[network],
    currency,
    issuer,
    stubProgrammeDepositAddress:
      config.XRPL_STUB_PROGRAMME_DEPOSIT_ADDRESS?.trim() || DEFAULT_STUB_PROGRAMME_DEPOSIT,
    faucetEnabled,
    faucetUrl: faucetEnabled
      ? config.XRPL_FAUCET_URL?.trim() || DEFAULT_FAUCET[network]
      : null,
  };
}

/** Soft resolve for routes that should return 422 instead of crashing boot. */
export function tryResolveRlusdNetworkConfig():
  | { ok: true; config: RlusdNetworkConfig }
  | { ok: false; error: string } {
  try {
    return { ok: true, config: resolveRlusdNetworkConfig() };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}
