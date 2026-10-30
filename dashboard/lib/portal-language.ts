import { formatBaseUnits } from '@/lib/forms/amount';
import { isInFlightStatus } from '@/lib/query/inFlight';
import { isStablecoin } from '@/lib/holdings';
import type { PlatformActivityItem, PlatformTokenBalance } from '@/lib/platformApi';

/** The only blockchain sentence a client sees, and only on account details. */
export const SETTLEMENT_SENTENCE =
  'Rheza uses blockchain technology for transactions and settlement.';

const SCALE = 6;

const ACCOUNT_ASSETS = new Set(['USDC', 'USDT', 'USD']);

export type PortalGroup = 'named' | 'last_mile';

export interface PortalOfferingCopy {
  group: PortalGroup;
  title: string;
  method: string;
  hint: string;
  description: string;
}

const OFFERINGS: Record<string, PortalOfferingCopy> = {
  'privy:wallet': {
    group: 'named',
    title: 'US account',
    method: 'Account',
    hint: 'Payments settle on this account.',
    description: 'The account this business uses to pay and collect.',
  },
  'privy:kyc': {
    group: 'named',
    title: 'US account',
    method: 'Identity',
    hint: 'Confirm this account before you add or cash out.',
    description: 'Identity for the US account. Rheza records the result.',
  },
  'privy:fiat_in': {
    group: 'named',
    title: 'United States',
    method: 'Card or bank',
    hint: 'Card is faster. Bank transfer follows banking hours.',
    description: 'Add money by card or a standing bank transfer.',
  },
  'privy:fiat_out': {
    group: 'named',
    title: 'United States',
    method: 'Bank payout',
    hint: 'Banking hours after you approve the payment.',
    description: 'Cash out to a bank account in your name.',
  },
  'privy:earn': {
    group: 'named',
    title: 'Interest',
    method: 'Interest',
    hint: 'The rate is posted on the account.',
    description: 'Interest on money held in the account.',
  },
  'honeycoin:fiat_in': {
    group: 'last_mile',
    title: 'Africa',
    method: 'Mobile money and bank',
    hint: 'A few minutes after you pay.',
    description: 'Collect from an African mobile money or bank account.',
  },
  'honeycoin:fiat_out': {
    group: 'last_mile',
    title: 'Africa',
    method: 'Mobile money and bank',
    hint: 'After your payment is confirmed.',
    description: 'Pay out to an African mobile money or bank account.',
  },
  'avenia:kyc': {
    group: 'last_mile',
    title: 'Brazil',
    method: 'Identity',
    hint: 'Brazil payments need a local identity check.',
    description: 'One identity check before PIX.',
  },
  'avenia:fiat_in': {
    group: 'last_mile',
    title: 'Brazil',
    method: 'PIX',
    hint: 'A few minutes after the PIX is paid. Quotes last 15 seconds.',
    description: 'Add money with PIX.',
  },
  'avenia:fiat_out': {
    group: 'last_mile',
    title: 'Brazil',
    method: 'PIX',
    hint: 'After you approve the payment. Quotes last 15 seconds.',
    description: 'Cash out with PIX.',
  },
  'onmeta:kyc': {
    group: 'last_mile',
    title: 'India',
    method: 'Identity',
    hint: 'India payments need a local identity check.',
    description: 'Identity is tied to the email on this account.',
  },
  'onmeta:fiat_in': {
    group: 'last_mile',
    title: 'India',
    method: 'UPI or bank',
    hint: 'A few minutes after the payment reference. The order expires in 3 hours without it.',
    description: 'Add money by UPI or bank transfer.',
  },
  'onmeta:fiat_out': {
    group: 'last_mile',
    title: 'India',
    method: 'Bank',
    hint: 'About one banking day after the payment is sent.',
    description: 'Cash out to an Indian bank account.',
  },
  'lydiam:fiat_in': {
    group: 'named',
    title: 'International account',
    method: 'Bank',
    hint: 'Available when the international account is open.',
    description: 'A later named account for major currencies.',
  },
  'bcb:fiat_in': {
    group: 'named',
    title: 'International account',
    method: 'Bank',
    hint: 'Available when the international account is open.',
    description: 'A later named account. Shown so you can choose it when it opens.',
  },
  'ripple_otc:fiat_out': {
    group: 'named',
    title: 'Treasury',
    method: 'By quote',
    hint: 'Quoted for the trade. Not an instant payment.',
    description: 'A later option for large conversions.',
  },
};

const FEE_LABELS: Record<string, string> = {
  none: 'Included',
  interim_privy_bridge_stripe: 'Card and bank',
  corridor_honeycoin: 'Local transfer',
  corridor_avenia: 'Local transfer',
  corridor_onmeta: 'Local transfer',
  majors_lydiam_bcb: 'International',
  otc_rfq: 'By quote',
  vault_apy: 'Variable',
};

export function isAccountAsset(asset: string | null | undefined): boolean {
  if (!asset) {
    return false;
  }
  return ACCOUNT_ASSETS.has(asset.trim().toUpperCase());
}

export function portalAssetSuffix(asset: string | null | undefined): string {
  if (!asset || isAccountAsset(asset) || asset.trim().toUpperCase() === 'RLUSD') {
    return '';
  }
  return asset.trim();
}

export function portalGroup(provider: string): PortalGroup {
  if (provider === 'honeycoin' || provider === 'avenia' || provider === 'onmeta') {
    return 'last_mile';
  }
  return 'named';
}

export function portalPlaceName(provider: string, region?: string | null): string {
  const copy = OFFERINGS[`${provider}:fiat_in`] ?? OFFERINGS[`${provider}:wallet`] ?? OFFERINGS[`${provider}:kyc`];
  if (copy) {
    return copy.title;
  }
  if (region && !/global|majors|otc|ethereum/i.test(region)) {
    return region;
  }
  return 'Account';
}

export function portalOffering(provider: string, capability: string): PortalOfferingCopy {
  return (
    OFFERINGS[`${provider}:${capability}`] ?? {
      group: portalGroup(provider),
      title: portalPlaceName(provider),
      method: capability.replaceAll('_', ' '),
      hint: 'Timing is confirmed on the quote.',
      description: 'A payment method on this account.',
    }
  );
}

export function portalFeeLabel(feeBand: string): string {
  return FEE_LABELS[feeBand] ?? 'See quote';
}

export function portalQuoteLine(fiatAmount: string, fiatCurrency: string, accountAmount: string): string {
  return `${fiatAmount} ${fiatCurrency} → ${accountAmount}`;
}

export function portalActivityKind(kind: string): string {
  if (kind === 'transfer' || kind === 'order' || kind === 'rail_order') {
    return 'Payment';
  }
  if (kind === 'wallet' || kind === 'wallet_action') {
    return 'Account';
  }
  if (kind === 'bank_link') {
    return 'Bank';
  }
  if (kind === 'business_payment') {
    return 'Payment';
  }
  return 'Payment';
}

export function portalActivityTitle(item: Pick<PlatformActivityItem, 'kind' | 'title' | 'counterparty_label'>): string {
  if (item.kind === 'wallet') {
    return 'Account opened';
  }
  if (item.kind === 'rail_order') {
    const inbound = item.title.startsWith('On-ramp') || item.title.startsWith('Added');
    const place = portalPlaceName(providerFromLabel(item.counterparty_label), item.counterparty_label);
    return inbound ? `Add money · ${place}` : `Cash out · ${place}`;
  }
  return item.title
    .replace(/\bOn-ramp\b/g, 'Add money')
    .replace(/\bOff-ramp\b/g, 'Cash out')
    .replace(/\bWallet transfer\b/g, 'Payment sent')
    .replace(/\bWallet added\b/g, 'Account opened')
    .replace(/\bWallet action\b/g, 'Account');
}

export function portalIsCashOut(direction: string): boolean {
  return direction === 'offramp' || direction === 'off_ramp' || direction === 'crypto_to_fiat';
}

export function portalDirectionLabel(direction: string): string {
  if (direction === 'onramp' || direction === 'on_ramp' || direction === 'fiat_to_crypto') {
    return 'Add money';
  }
  if (direction === 'offramp' || direction === 'off_ramp' || direction === 'crypto_to_fiat') {
    return 'Cash out';
  }
  if (direction === 'in') {
    return 'Incoming';
  }
  if (direction === 'out') {
    return 'Outgoing';
  }
  return 'Account';
}

export function stableAccountAmount(balances: PlatformTokenBalance[]): string | null {
  let sum = 0n;
  let found = false;
  for (const row of balances) {
    if (!isStablecoin(row.asset)) {
      continue;
    }
    const scaled = integerToScale(row.amount, row.decimals, SCALE);
    if (scaled == null) {
      continue;
    }
    sum += scaled;
    found = true;
  }
  if (!found) {
    return null;
  }
  return ungrouped(formatBaseUnits(sum.toString(), SCALE));
}

export function inProgressAccountAmount(
  items: Array<Pick<PlatformActivityItem, 'status' | 'amount' | 'asset'>>,
): string | null {
  let sum = 0n;
  let found = false;
  for (const item of items) {
    if (!isInFlightStatus(item.status) || !item.amount || !isAccountAsset(item.asset)) {
      continue;
    }
    const scaled = decimalToScale(item.amount, SCALE);
    if (scaled == null) {
      continue;
    }
    sum += scaled;
    found = true;
  }
  if (!found) {
    return null;
  }
  return ungrouped(formatBaseUnits(sum.toString(), SCALE));
}

function providerFromLabel(label: string | null | undefined): string {
  const value = (label ?? '').trim().toLowerCase();
  if (value.includes('honey')) {
    return 'honeycoin';
  }
  if (value.includes('avenia')) {
    return 'avenia';
  }
  if (value.includes('onmeta') || value.includes('india')) {
    return 'onmeta';
  }
  if (value.includes('privy') || value.includes('bridge')) {
    return 'privy';
  }
  if (value.includes('lydiam') || value.includes('bcb')) {
    return 'lydiam';
  }
  return value;
}

function ungrouped(value: string): string {
  return value.replace(/,/g, '');
}

function integerToScale(amount: string, decimals: number, scale: number): bigint | null {
  if (!/^-?\d+$/.test(amount)) {
    return null;
  }
  const negative = amount.startsWith('-');
  let value = BigInt(negative ? amount.slice(1) : amount);
  if (decimals < scale) {
    value *= 10n ** BigInt(scale - decimals);
  } else if (decimals > scale) {
    const factor = 10n ** BigInt(decimals - scale);
    if (value % factor !== 0n) {
      return null;
    }
    value /= factor;
  }
  return negative ? -value : value;
}

function decimalToScale(amount: string, scale: number): bigint | null {
  const trimmed = amount.trim().replace(/,/g, '');
  if (!/^-?\d+(?:\.\d+)?$/.test(trimmed)) {
    return null;
  }
  const negative = trimmed.startsWith('-');
  const unsigned = negative ? trimmed.slice(1) : trimmed;
  const [whole, fraction = ''] = unsigned.split('.');
  if (fraction.length > scale && /[1-9]/.test(fraction.slice(scale))) {
    return null;
  }
  const padded = `${fraction}${'0'.repeat(scale)}`.slice(0, scale);
  const digits = `${whole}${padded}`.replace(/^0+(?=\d)/, '') || '0';
  const value = BigInt(digits);
  return negative ? -value : value;
}
