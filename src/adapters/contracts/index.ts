/**
 * Provider contracts, defined before any adapter that implements them.
 *
 * Six capabilities, each a separate interface so a provider declares only what
 * it actually does: Privy implements five of them, Honeycoin two.
 */
export * from './common.js';
export * from './wallet.provider.js';
export * from './kyc.provider.js';
export * from './identity-capture.provider.js';
export * from './compliance-screening.provider.js';
export * from './organization.provider.js';
export * from './ramp.provider.js';
export * from './bank-account.provider.js';
export * from './swap.provider.js';
export * from './lending.provider.js';
export * from './business-payments.provider.js';
