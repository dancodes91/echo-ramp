/**
 * Explicit rail picker. Every capable rail is returned side by side.
 * Nothing here ranks, scores, or auto-selects a provider.
 *
 * A quote or KYC failure on one rail is isolated. It must not hide or
 * disable another working rail.
 */
import { honeycoinPublishedCountry } from '../adapters/honeycoin/honeycoin-map.js';
import { hubOfferingsForCapability, quoteFiatForOffering } from '../domain/hub-catalog.js';
import {
  AccountAccessRole,
  MovementDirection,
  ProviderCapability,
  VerificationStatus,
} from '../types/index.js';
import { accountService } from './account.service.js';
import { connectionService, type ConnectionView } from './connection.service.js';
import { railService, type RailProviderId, type RailQuoteView } from './rail.service.js';

export type RailBlocker =
  | 'coming_soon'
  | 'not_configured'
  | 'wallet_missing'
  | 'kyc_required'
  | 'connection_pending'
  | 'quote_failed'
  | null;

export interface RailUptimeView {
  readonly currency: string;
  readonly overall_status: string;
  readonly collection_status: string | null;
  readonly payout_status: string | null;
}

export interface RailLimitsView {
  readonly user_limit: string | null;
  readonly remaining_amount: string | null;
  readonly note: string | null;
}

export interface RailOptionView {
  readonly provider: string;
  readonly display_name: string;
  readonly region: string;
  readonly capability: ProviderCapability;
  readonly selectable: boolean;
  readonly blocker: RailBlocker;
  readonly fee_band: string;
  readonly settlement_hint: string;
  readonly href: string;
  readonly default_fiat: string | null;
  readonly connection_status: string;
  readonly verification_status: VerificationStatus;
  readonly quote: RailQuoteView | null;
  readonly quote_error: string | null;
  readonly uptime: RailUptimeView | null;
  readonly limits: RailLimitsView | null;
}

const CORRIDOR_PROVIDERS = new Set<RailProviderId>(['honeycoin', 'avenia', 'onmeta']);

function isCorridorProvider(provider: string): provider is RailProviderId {
  return CORRIDOR_PROVIDERS.has(provider as RailProviderId);
}

function capabilityFor(direction: MovementDirection): ProviderCapability {
  return direction === MovementDirection.FiatToCrypto
    ? ProviderCapability.FiatIn
    : ProviderCapability.FiatOut;
}

function blockerFor(
  connection: ConnectionView | undefined,
  kyc: ConnectionView | undefined,
): RailBlocker {
  if (!connection) {
    return 'not_configured';
  }
  if (connection.status === 'coming_soon') {
    return 'coming_soon';
  }
  if (connection.status === 'not_configured' || !connection.configured) {
    return 'not_configured';
  }
  if (connection.outstanding_requirements.includes('Provision a Privy wallet first')) {
    return 'wallet_missing';
  }
  if (connection.provider === 'avenia' || connection.provider === 'onmeta') {
    const verification = kyc?.verification_status ?? connection.verification_status;
    if (verification === VerificationStatus.NotStarted || kyc?.status === 'not_started' || !kyc) {
      return 'kyc_required';
    }
    if (verification === VerificationStatus.Rejected || verification === VerificationStatus.Expired) {
      return 'kyc_required';
    }
  }
  if (connection.status === 'failed' || connection.status === 'suspended') {
    return 'connection_pending';
  }
  return null;
}

export class RailPickerService {
  async listOptions(input: {
    userId: string;
    accountId: string;
    direction: MovementDirection;
    amount?: string;
    fiatCurrency?: string;
    asset?: string;
  }): Promise<RailOptionView[]> {
    await accountService.requireAccess(input.userId, input.accountId, AccountAccessRole.Viewer);
    const capability = capabilityFor(input.direction);
    const connections = await connectionService.list(input.userId, input.accountId);
    const byKey = new Map(connections.map((row) => [`${row.provider}:${row.capability}`, row]));

    const options = hubOfferingsForCapability(capability).map((offering) => {
      const connection = byKey.get(`${offering.provider}:${offering.capability}`);
      const kyc = byKey.get(`${offering.provider}:${ProviderCapability.Kyc}`);
      const blocker = blockerFor(connection, kyc);
      const selectable =
        blocker === null && offering.availability === 'live' && Boolean(connection?.configured);
      return {
        offering,
        connection,
        blocker,
        selectable,
      };
    });

    const quotes = await Promise.allSettled(
      options.map(async (option) => {
        if (
          !option.selectable ||
          !input.amount ||
          !isCorridorProvider(option.offering.provider)
        ) {
          return null;
        }
        const fiat = quoteFiatForOffering(
          option.offering,
          input.fiatCurrency,
          (currency) => honeycoinPublishedCountry(currency) !== null,
        );
        if (!fiat) {
          return null;
        }
        return railService.quote({
          userId: input.userId,
          accountId: input.accountId,
          provider: option.offering.provider,
          direction: input.direction,
          fiatCurrency: fiat,
          amount: input.amount,
          asset: input.asset,
        });
      }),
    );

    const extras = await Promise.allSettled(
      options.map(async (option) => {
        if (!option.connection?.configured || option.blocker === 'coming_soon') {
          return { uptime: null, limits: null };
        }
        if (option.offering.provider === 'honeycoin') {
          const fiat =
            quoteFiatForOffering(
              option.offering,
              input.fiatCurrency,
              (currency) => honeycoinPublishedCountry(currency) !== null,
            ) ?? 'KES';
          const rows = await railService.listUptime(input.userId, input.accountId, fiat);
          const row = rows[0];
          return {
            uptime: row
              ? {
                  currency: row.currency,
                  overall_status: row.overallStatus,
                  collection_status: row.collectionStatus,
                  payout_status: row.payoutStatus,
                }
              : null,
            limits: null,
          };
        }
        if (option.offering.provider === 'onmeta' && option.selectable) {
          const limits = await railService.onmetaLimits(input.userId, input.accountId);
          return {
            uptime: null,
            limits: {
              user_limit: limits.userLimit,
              remaining_amount: limits.remainingAmount,
              note: 'Basic KYC is typically ₹100,000 per transaction and ₹20,000 per day.',
            },
          };
        }
        return { uptime: null, limits: null };
      }),
    );

    return options.map((option, index) => {
      const settled = quotes[index];
      const extra = extras[index];
      let quote: RailQuoteView | null = null;
      let quoteError: string | null = null;
      let blocker = option.blocker;
      if (settled?.status === 'fulfilled') {
        quote = settled.value;
      } else if (settled?.status === 'rejected') {
        quoteError = settled.reason instanceof Error ? settled.reason.message : 'Quote failed';
        blocker = blocker ?? 'quote_failed';
      }
      const extraValue = extra?.status === 'fulfilled' ? extra.value : { uptime: null, limits: null };
      return {
        provider: option.offering.provider,
        display_name: option.offering.displayName,
        region: option.offering.region,
        capability: option.offering.capability,
        selectable: option.selectable,
        blocker,
        fee_band: option.connection?.fee_band ?? option.offering.feeBand,
        settlement_hint: option.offering.settlementHint,
        href: option.offering.href,
        default_fiat: option.offering.defaultFiat,
        connection_status: option.connection?.status ?? 'not_started',
        verification_status: option.connection?.verification_status ?? VerificationStatus.NotStarted,
        quote,
        quote_error: quoteError,
        uptime: extraValue.uptime,
        limits: extraValue.limits,
      };
    });
  }
}

export const railPickerService = new RailPickerService();
