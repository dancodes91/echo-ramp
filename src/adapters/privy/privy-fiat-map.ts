/**
 * Maps Privy/Bridge fiat envelopes onto Rheza's rails, currencies and money.
 *
 * Privy decimal strings and rail names stay in this file. Services persist
 * only {@link BankAccountRail}, ISO-4217 currency codes and {@link Money}.
 */
import type { BankAccountRail } from '../contracts/bank-account.provider.js';
import type { MovementTransitionReason } from '../../domain/movement-state.js';
import { formatMoney, moneyFromDecimalString, type Money } from '../../domain/money.js';
import { fromProviderChainCode, toProviderChainCode } from '../../lib/chains.js';
import { requireToken } from '../../lib/tokens.js';
import { MovementStatus } from '../../types/index.js';
import { mapPrivyActionStatus } from './privy-kyc-map.js';

export const PRIVY_FIAT_PROVIDER = 'bridge' as const;

export const FIAT_DECIMALS = 2;

const CURRENCY_RAIL: Readonly<Record<string, BankAccountRail>> = {
  USD: 'us_ach',
  EUR: 'sepa',
  GBP: 'gbp_faster_payments',
  BRL: 'pix',
};

const PRIVY_RAIL_TO_ECHO: Readonly<Record<string, BankAccountRail>> = {
  ach_push: 'us_ach',
  ach: 'us_ach',
  wire: 'us_wire',
  fednow: 'us_ach',
  sepa: 'sepa',
  faster_payments: 'gbp_faster_payments',
  pix: 'pix',
  swift: 'swift',
};

const ECHO_RAIL_TO_ACCOUNT_TYPE: Readonly<Record<BankAccountRail, 'us' | 'gb' | 'iban' | 'pix' | 'swift'>> = {
  us_ach: 'us',
  us_wire: 'us',
  gbp_faster_payments: 'gb',
  sepa: 'iban',
  pix: 'pix',
  swift: 'swift',
  upi: 'iban',
  india_imps: 'iban',
  mobile_money: 'pix',
  local_bank: 'us',
};

const ACCOUNT_TYPE_TO_RAIL: Readonly<Record<string, BankAccountRail>> = {
  us: 'us_ach',
  gb: 'gbp_faster_payments',
  iban: 'sepa',
  pix: 'pix',
  swift: 'swift',
};

export function normaliseFiatCurrency(raw: string): string {
  return raw.trim().toUpperCase();
}

export function defaultRailForCurrency(currency: string): BankAccountRail {
  return CURRENCY_RAIL[normaliseFiatCurrency(currency)] ?? 'local_bank';
}

export function mapPrivyPaymentRail(raw: string | null | undefined): BankAccountRail {
  if (!raw) {
    return 'local_bank';
  }
  return PRIVY_RAIL_TO_ECHO[raw.trim().toLowerCase()] ?? 'local_bank';
}

export function mapPrivyAccountType(raw: string | null | undefined): BankAccountRail {
  if (!raw) {
    return 'local_bank';
  }
  return ACCOUNT_TYPE_TO_RAIL[raw.trim().toLowerCase()] ?? 'local_bank';
}

export function toPrivyAccountType(rail: BankAccountRail): 'us' | 'gb' | 'iban' | 'pix' | 'swift' {
  return ECHO_RAIL_TO_ACCOUNT_TYPE[rail];
}

export function toPrivyCurrency(currency: string): string {
  return normaliseFiatCurrency(currency).toLowerCase();
}

export function toPrivyAsset(symbol: string): string {
  return symbol.trim().toLowerCase();
}

export function fromPrivyAsset(raw: string): string {
  return raw.trim().toUpperCase();
}

export function toPrivyChain(caip2: string): string {
  return toProviderChainCode('privy', caip2);
}

export function fromPrivyChain(code: string): string | null {
  return fromProviderChainCode('privy', code)?.caip2 ?? null;
}

export function fiatMoneyFromPrivy(amount: string, currency: string): Money {
  return moneyFromDecimalString(amount, FIAT_DECIMALS, normaliseFiatCurrency(currency));
}

export function cryptoMoneyFromPrivy(amount: string, asset: string, chain: string): Money {
  const token = requireToken(chain, fromPrivyAsset(asset));
  return moneyFromDecimalString(amount, token.decimals, token.symbol);
}

export function toPrivyAmount(value: Money): string {
  return formatMoney(value);
}

export function mapPayoutActionStatus(raw: string | null | undefined): {
  status: MovementStatus;
  reason: MovementTransitionReason;
} {
  return mapPrivyActionStatus(raw);
}

export function mapDepositStage(stage: 'started' | 'completed' | 'failed'): {
  status: MovementStatus;
  reason: MovementTransitionReason;
} {
  if (stage === 'completed') {
    return { status: MovementStatus.Confirmed, reason: 'provider_settled' };
  }
  if (stage === 'failed') {
    return { status: MovementStatus.Failed, reason: 'provider_rejected' };
  }
  return { status: MovementStatus.Submitted, reason: 'provider_accepted' };
}

export function lastFour(value: string | null | undefined): string | null {
  if (!value) {
    return null;
  }
  const digits = value.replace(/\s+/g, '');
  if (digits.length < 4) {
    return digits;
  }
  return digits.slice(-4);
}

export function maskIdentifier(last4: string | null | undefined): string {
  return last4 && last4.length > 0 ? `····${last4}` : '····';
}

export function onChainStepConfirmed(
  steps: readonly { readonly type?: string; readonly status?: string }[] | null | undefined,
): boolean {
  if (!steps) {
    return false;
  }
  return steps.some((step) => {
    const type = (step.type ?? '').toLowerCase();
    const status = (step.status ?? '').toLowerCase();
    return (type === 'evm_transaction' || type === 'svm_transaction') && status === 'confirmed';
  });
}

/**
 * Retrying a payout that already left the wallet would send a second transfer.
 * `rejected` (nothing broadcast) is the only terminal failure that is safe.
 */
export function payoutRetryable(input: {
  readonly status: string;
  readonly onChainConfirmed: boolean;
}): boolean {
  const status = input.status.trim().toLowerCase();
  if (status === 'rejected') {
    return !input.onChainConfirmed;
  }
  return false;
}
