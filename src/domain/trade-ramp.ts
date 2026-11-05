/**
 * N3XT is the USD ramp. Rheza escrow stays on the trade Safe.
 * Withdrawal, embedded onboarding, and NDDID are not in the confirmed API.
 */

export const TRADE_RAMP_CAPABILITIES = {
  provider: 'n3xt',
  escrow: 'safe',
  programmable_escrow: 'not_used',
  usd_record: 'unverified_manual_record',
  withdrawal: 'pending_provider_confirmation',
  embedded_onboarding: 'pending_provider_confirmation',
  nddid_allowlist: 'pending_provider_confirmation',
  ndd_contract: 'pending_provider_confirmation',
} as const;

export const RAMP_PENDING_MESSAGES = {
  withdrawal: 'N3XT withdrawal is pending provider confirmation. Rheza did not submit a payment.',
  embedded_onboarding: 'Embedded N3XT onboarding is pending provider confirmation.',
  nddid_allowlist: 'NDDID allowlisting is pending provider confirmation. No contract address is configured.',
} as const;
