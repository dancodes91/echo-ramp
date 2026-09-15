/**
 * Echo's product catalog for the connection hub and rail picker.
 *
 * This is not a router. Order is display order only and carries no preference.
 * Settlement and fee-band strings are Echo commercial labels, not live
 * provider quotes. Live rates stay on the adapter boundary.
 */
import { ProviderCapability } from '../types/index.js';

export type HubAvailability = 'live' | 'coming_soon';

export interface HubOffering {
  readonly provider: string;
  readonly displayName: string;
  readonly capability: ProviderCapability;
  readonly region: string;
  readonly feeBand: string;
  readonly settlementHint: string;
  readonly href: string;
  readonly availability: HubAvailability;
  readonly defaultFiat: string | null;
  readonly description: string;
}

export const HUB_OFFERINGS: readonly HubOffering[] = [
  {
    provider: 'privy',
    displayName: 'Privy wallet',
    capability: ProviderCapability.Wallet,
    region: 'Global',
    feeBand: 'none',
    settlementHint: 'On-chain confirmations on Base',
    href: '/platform/crypto',
    availability: 'live',
    defaultFiat: null,
    description: 'User-owned embedded EVM wallet. Rheza never holds the keys.',
  },
  {
    provider: 'privy',
    displayName: 'Privy verification',
    capability: ProviderCapability.Kyc,
    region: 'Global',
    feeBand: 'none',
    settlementHint: 'Provider-owned KYC/KYB',
    href: '/platform/verification',
    availability: 'live',
    defaultFiat: null,
    description: 'Privy/Bridge identity. Rheza records the verdict; it does not decide.',
  },
  {
    provider: 'privy',
    displayName: 'Privy banking',
    capability: ProviderCapability.FiatIn,
    region: 'USD / EUR / GBP',
    feeBand: 'interim_privy_bridge_stripe',
    settlementHint: 'Banking hours for ACH/SEPA; card is faster at higher bp',
    href: '/platform/add-money?rail=privy',
    availability: 'live',
    defaultFiat: 'USD',
    description: 'Bridge named deposit account and Stripe card. Interim majors rail.',
  },
  {
    provider: 'privy',
    displayName: 'Privy payouts',
    capability: ProviderCapability.FiatOut,
    region: 'USD / EUR / GBP / PIX',
    feeBand: 'interim_privy_bridge_stripe',
    settlementHint: 'Banking hours after the on-chain debit confirms',
    href: '/platform/cash-out?rail=privy',
    availability: 'live',
    defaultFiat: 'USD',
    description: 'External fiat account + wallet payout. Replaces audit-only cash-out.',
  },
  {
    provider: 'privy',
    displayName: 'Privy Earn',
    capability: ProviderCapability.Earn,
    region: 'Ethereum',
    feeBand: 'vault_apy',
    settlementHint: 'Vault share settlement on the Earn chain',
    href: '/platform/earn',
    availability: 'live',
    defaultFiat: null,
    description: 'Morpho and other Privy-native vaults against the user wallet.',
  },
  {
    provider: 'honeycoin',
    displayName: 'Honeycoin',
    capability: ProviderCapability.FiatIn,
    region: 'Africa',
    feeBand: 'corridor_honeycoin',
    settlementHint: 'Typically minutes after mobile-money or bank payment',
    href: '/platform/add-money?rail=honeycoin',
    availability: 'live',
    defaultFiat: 'KES',
    description: 'Africa corridor into USDC on Base. Honeycoin does not KYC the end user.',
  },
  {
    provider: 'honeycoin',
    displayName: 'Honeycoin',
    capability: ProviderCapability.FiatOut,
    region: 'Africa',
    feeBand: 'corridor_honeycoin',
    settlementHint: 'Payout after the exact USDC send confirms',
    href: '/platform/cash-out?rail=honeycoin',
    availability: 'live',
    defaultFiat: 'KES',
    description: 'Africa cash-out from the Privy wallet. Not the merchant-float payout API.',
  },
  {
    provider: 'avenia',
    displayName: 'Avenia',
    capability: ProviderCapability.Kyc,
    region: 'Brazil',
    feeBand: 'none',
    settlementHint: 'Avenia owns Level 1 KYC',
    href: '/platform/verification?provider=avenia',
    availability: 'live',
    defaultFiat: 'BRL',
    description: 'One INDIVIDUAL subaccount per Rheza account. Required before PIX tickets.',
  },
  {
    provider: 'avenia',
    displayName: 'Avenia',
    capability: ProviderCapability.FiatIn,
    region: 'Brazil',
    feeBand: 'corridor_avenia',
    settlementHint: 'Minutes after the PIX is paid. Quotes last 15 seconds.',
    href: '/platform/add-money?rail=avenia',
    availability: 'live',
    defaultFiat: 'BRL',
    description: 'PIX brCode on-ramp to the Privy address on Base.',
  },
  {
    provider: 'avenia',
    displayName: 'Avenia',
    capability: ProviderCapability.FiatOut,
    region: 'Brazil',
    feeBand: 'corridor_avenia',
    settlementHint: 'PIX out after the permit is accepted. Quotes last 15 seconds.',
    href: '/platform/cash-out?rail=avenia',
    availability: 'live',
    defaultFiat: 'BRL',
    description: 'PERMIT off-ramp from the Privy wallet. No INTERNAL custodial balance.',
  },
  {
    provider: 'onmeta',
    displayName: 'OnMeta',
    capability: ProviderCapability.Kyc,
    region: 'India',
    feeBand: 'none',
    settlementHint: 'OnMeta widget (PAN / Aadhaar / liveness)',
    href: '/platform/verification?provider=onmeta',
    availability: 'live',
    defaultFiat: 'INR',
    description: 'OnMeta identifies the user by email. Rheza stores that email only.',
  },
  {
    provider: 'onmeta',
    displayName: 'OnMeta',
    capability: ProviderCapability.FiatIn,
    region: 'India',
    feeBand: 'corridor_onmeta',
    settlementHint: '3–5 minutes after UTR; order expires in 3 hours without it',
    href: '/platform/add-money?rail=onmeta',
    availability: 'live',
    defaultFiat: 'INR',
    description: 'UPI/IMPS on-ramp. Basic KYC is typically ₹100,000/tx and ₹20,000/day.',
  },
  {
    provider: 'onmeta',
    displayName: 'OnMeta',
    capability: ProviderCapability.FiatOut,
    region: 'India',
    feeBand: 'corridor_onmeta',
    settlementHint: '~24 banking hours after the exact USDC send; ~1% TDS',
    href: '/platform/cash-out?rail=onmeta',
    availability: 'live',
    defaultFiat: 'INR',
    description: 'Send USDC to OnMeta, then submit the tx hash. Not the merchant wallet.',
  },
  {
    provider: 'lydiam',
    displayName: 'Lydiam / BCB',
    capability: ProviderCapability.FiatIn,
    region: 'Majors',
    feeBand: 'majors_lydiam_bcb',
    settlementHint: 'Programme rails when onboarded',
    href: '/platform/connections',
    availability: 'coming_soon',
    defaultFiat: 'USD',
    description: 'Cheap majors FX. Shown so the client can choose it later — not auto-selected.',
  },
  {
    provider: 'bcb',
    displayName: 'BCB Group',
    capability: ProviderCapability.FiatIn,
    region: 'Majors',
    feeBand: 'majors_lydiam_bcb',
    settlementHint: 'Named VA via Lydiam when live',
    href: '/platform/connections',
    availability: 'coming_soon',
    defaultFiat: 'EUR',
    description: 'Placeholder. Rheza integrates via Lydiam, not BCB retail-direct.',
  },
  {
    provider: 'ripple_otc',
    displayName: 'Ripple OTC',
    capability: ProviderCapability.FiatOut,
    region: 'OTC',
    feeBand: 'otc_rfq',
    settlementHint: 'RFQ window; not a retail instant rail',
    href: '/platform/connections',
    availability: 'coming_soon',
    defaultFiat: 'USD',
    description: 'Later choosable conversion. Not Digital Vega and not auto-routed.',
  },
];

export function hubOfferingsForCapability(capability: ProviderCapability): readonly HubOffering[] {
  return HUB_OFFERINGS.filter((offering) => offering.capability === capability);
}

/**
 * Fiat used when asking a rail for a live quote. Each rail is quoted in its
 * own corridor. A BRL compare must not force Honeycoin or OnMeta through PIX.
 */
export function quoteFiatForOffering(
  offering: Pick<HubOffering, 'provider' | 'defaultFiat'>,
  requestedFiat?: string,
  honeycoinSupports?: (currency: string) => boolean,
): string | null {
  const requested = requestedFiat?.trim().toUpperCase() || undefined;
  if (offering.provider === 'honeycoin') {
    if (requested && honeycoinSupports?.(requested)) {
      return requested;
    }
    return offering.defaultFiat;
  }
  if (requested && offering.defaultFiat && requested === offering.defaultFiat) {
    return requested;
  }
  return offering.defaultFiat;
}

export function railActivityLabel(provider: string, corridor: string | null, fiat: string): string {
  const offering = HUB_OFFERINGS.find((row) => row.provider === provider && row.capability !== ProviderCapability.Kyc);
  const name = offering?.displayName ?? provider;
  const region = offering?.region ?? corridor ?? '';
  return region ? `${name} · ${region} · ${fiat}` : `${name} · ${fiat}`;
}
