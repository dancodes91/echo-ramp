/**
 * Honeycoin Africa corridor: on-ramp to the user's Privy address, off-ramp
 * from that same wallet. Never `POST /api/b2b/fiat/payout` — that debits a
 * merchant float we do not hold.
 *
 * Honeycoin does not KYC the end user. Do not invent a Honey KYC approval;
 * Identity still comes from Privy/Bridge (or Sumsub if that provider is enabled).
 */
import { createHash } from 'node:crypto';
import { z } from 'zod';

import { config } from '../../config/index.js';
import { useHoneycoinLiveHttp } from '../../lib/adapter-mode.js';
import { applyRate, formatMoney, type Money } from '../../domain/money.js';
import { CHAIN_BASE } from '../../lib/chains.js';
import { MovementDirection, MovementStatus } from '../../types/index.js';
import { AdapterError } from '../adapter.types.js';
import type {
  PaymentInstruction,
  ProviderEvent,
  ProviderQuote,
  ProviderRef,
  WebhookRequest,
  WebhookVerification,
} from '../contracts/common.js';
import type {
  RampMovement,
  RampMovementInput,
  RampProvider,
  RampQuoteInput,
} from '../contracts/ramp.provider.js';
import { getHoneycoinClient, honeycoinTransactionPath, type HoneycoinClient } from './honeycoin.client.js';
import {
  bankInstruction,
  digitsOnlyPhone,
  evmSendInstruction,
  fiatDecimals,
  hostedInstruction,
  mapHoneycoinStatus,
  mobileMoneyInstruction,
  moneyFromHoneycoinJson,
  normaliseHoneycoinCountry,
  parseHoneycoinWebhook,
  PROVIDER,
  QUOTE_TTL_MS,
  quoteDirection,
  rateFromHoneycoinJson,
  requireHoneycoinAsset,
  requireHoneycoinChain,
  settlementToken,
  stubRate,
  toHoneycoinJsonAmount,
  toOnrampMethod,
  toOfframpDestination,
  verifyHoneycoinWebhook,
  webhookEventId,
  assertTimeLimitedVirtualAccount,
  type HoneycoinOnrampMethod,
} from './honeycoin-map.js';

const rateSchema = z.object({
  success: z.boolean(),
  data: z.object({
    conversionRate: z.union([z.number(), z.string()]),
    convertedAmount: z.union([z.number(), z.string()]).optional(),
  }),
});

const onrampSchema = z.object({
  success: z.boolean(),
  data: z
    .object({
      transactionId: z.string().min(1),
      stepRequired: z.string().optional(),
      redirectUrl: z.string().url().optional(),
      status: z.string().optional(),
      chargeStatus: z.string().optional(),
      virtualAccount: z
        .object({
          accountNumber: z.string().optional(),
          accountName: z.string().optional(),
          bankName: z.string().optional(),
          bankCode: z.string().optional(),
          permanent: z.boolean().optional(),
          expiresAt: z.union([z.string(), z.number()]).optional(),
        })
        .passthrough()
        .optional(),
    })
    .passthrough(),
});

const offrampSchema = z.object({
  success: z.boolean(),
  data: z.object({
    transactionId: z.string().min(1),
    address: z.string().min(1),
    addressId: z.string().optional(),
    expectedAmount: z.union([z.number(), z.string()]).optional(),
    expiresAt: z.union([z.number(), z.string()]),
  }),
});

const transactionSchema = z.object({
  success: z.boolean(),
  data: z
    .object({
      transactionId: z.string().min(1),
      type: z.string().optional(),
      status: z.string().optional(),
      chargeStatus: z.string().optional(),
      senderCurrency: z.string().optional(),
      senderAmount: z.union([z.number(), z.string()]).optional(),
      receiverCurrency: z.string().optional(),
      receiverAmount: z.union([z.number(), z.string()]).optional(),
      cryptoAmount: z.union([z.number(), z.string()]).optional(),
      amount: z.union([z.number(), z.string()]).optional(),
      chain: z.string().optional(),
      externalReference: z.string().optional(),
      receiverAddress: z.string().optional(),
      depositAddress: z.string().optional(),
      address: z.string().optional(),
      txId: z.string().optional(),
      refundTransactionHash: z.string().optional(),
      failureReason: z.string().optional(),
      expiresAt: z.union([z.number(), z.string()]).optional(),
    })
    .passthrough(),
});

const banksSchema = z.object({
  success: z.boolean(),
  data: z.array(
    z
      .object({
        id: z.union([z.string(), z.number()]).optional(),
        code: z.string().optional(),
        name: z.string(),
      })
      .passthrough(),
  ),
});

const momoSchema = z.object({
  success: z.boolean(),
  data: z.array(
    z
      .object({
        id: z.string(),
        name: z.string(),
        currency: z.string().optional(),
        countryCode: z.string().optional(),
      })
      .passthrough(),
  ),
});

const resolveSchema = z.object({
  success: z.boolean(),
  data: z.object({
    accountId: z.string().optional(),
    accountName: z.string(),
  }),
});

const uptimeSchema = z.object({
  success: z.boolean(),
  data: z.array(
    z.object({
      currency: z.string(),
      overallStatus: z.string(),
      collectionStatus: z.string().optional(),
      payoutStatus: z.string().optional(),
      lastUpdated: z.string().optional(),
    }),
  ),
});

export interface HoneycoinChargeDetails {
  readonly phoneNumber?: string;
  readonly momoOperatorId?: string;
  readonly email?: string;
  readonly successRedirectUrl?: string;
  readonly failureRedirectUrl?: string;
}

export interface HoneycoinPayoutMethod {
  readonly accountName: string;
  readonly accountNumber: string;
  readonly code?: string;
  readonly businessNumber?: string;
}

export interface HoneycoinMovementInput extends RampMovementInput {
  readonly chargeDetails?: HoneycoinChargeDetails;
  readonly payoutMethod?: HoneycoinPayoutMethod;
}

export interface HoneycoinCatalogBank {
  readonly code: string;
  readonly name: string;
}

export interface HoneycoinCatalogOperator {
  readonly id: string;
  readonly name: string;
  readonly currency: string | null;
  readonly country: string | null;
}

export interface HoneycoinResolvedAccount {
  readonly accountId: string | null;
  readonly accountName: string;
}

export interface HoneycoinUptime {
  readonly currency: string;
  readonly overallStatus: string;
  readonly collectionStatus: string | null;
  readonly payoutStatus: string | null;
  readonly lastUpdated: string | null;
}

const stubQuotes = new Map<string, ProviderQuote>();
const stubMovements = new Map<string, RampMovement>();

function quoteId(input: RampQuoteInput): string {
  const amount = input.fiatAmount ?? input.cryptoAmount;
  return createHash('sha256')
    .update(
      [
        input.direction,
        input.fiatCurrency,
        input.crypto.asset,
        amount ? formatMoney(amount) : '0',
        input.method ?? '',
        input.countryCode ?? '',
      ].join('|'),
    )
    .digest('hex')
    .slice(0, 24);
}

function parseExpiry(raw: string | number | undefined): Date | null {
  if (raw === undefined) {
    return null;
  }
  if (typeof raw === 'number') {
    return new Date(raw < 1e12 ? raw * 1000 : raw);
  }
  const asNumber = Number(raw);
  if (Number.isFinite(asNumber) && /^\d+$/.test(raw)) {
    return new Date(asNumber < 1e12 ? asNumber * 1000 : asNumber);
  }
  const parsed = new Date(raw);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function requireChargeDetails(
  method: HoneycoinOnrampMethod,
  fiatCurrency: string,
  details: HoneycoinChargeDetails | undefined,
): HoneycoinChargeDetails {
  const charge = details ?? {};
  if (method === 'momo') {
    if (!charge.phoneNumber || !charge.momoOperatorId) {
      throw new AdapterError(
        'Mobile money on-ramp requires phoneNumber and momoOperatorId',
        PROVIDER,
        'charge_details_required',
        422,
      );
    }
    return {
      phoneNumber: digitsOnlyPhone(charge.phoneNumber),
      momoOperatorId: charge.momoOperatorId,
      email: charge.email,
    };
  }
  if (!charge.email) {
    throw new AdapterError(
      `${method} on-ramp requires chargeDetails.email`,
      PROVIDER,
      'charge_details_required',
      422,
    );
  }
  if (method === 'opay' && fiatCurrency !== 'NGN') {
    throw new AdapterError('OPay on-ramp is NGN-only', PROVIDER, 'unsupported_currency', 422);
  }
  return charge;
}

function requirePayoutMethod(
  destination: ReturnType<typeof toOfframpDestination>,
  payout: HoneycoinPayoutMethod | undefined,
): HoneycoinPayoutMethod {
  if (!payout?.accountName || !payout.accountNumber) {
    throw new AdapterError(
      'Off-ramp requires payoutMethod.accountName and accountNumber',
      PROVIDER,
      'payout_method_required',
      422,
    );
  }
  if (destination === 'Bank Account' && !payout.code) {
    throw new AdapterError('Bank off-ramp requires payoutMethod.code', PROVIDER, 'payout_method_required', 422);
  }
  if (destination === 'Paybill' && !payout.businessNumber) {
    throw new AdapterError(
      'Paybill off-ramp requires payoutMethod.businessNumber',
      PROVIDER,
      'payout_method_required',
      422,
    );
  }
  if (destination === 'MoMo') {
    return {
      accountName: payout.accountName,
      accountNumber: digitsOnlyPhone(payout.accountNumber),
      ...(payout.code ? { code: payout.code } : {}),
    };
  }
  return payout;
}

export class HoneycoinAdapter implements RampProvider {
  readonly provider = PROVIDER;

  constructor(
    private readonly client: HoneycoinClient = getHoneycoinClient(),
    private readonly liveHttp = useHoneycoinLiveHttp(),
  ) {}

  async quote(input: RampQuoteInput): Promise<ProviderQuote> {
    requireHoneycoinChain(input.crypto.chain);
    const token = settlementToken(requireHoneycoinAsset(input.crypto.asset), input.crypto.chain);
    const fiatCurrency = input.fiatCurrency.toUpperCase();
    const direction = quoteDirection(input.direction);
    const fiatDecimalsValue = fiatDecimals(fiatCurrency);
    const country = normaliseHoneycoinCountry(input.countryCode, fiatCurrency);

    if (direction === 'onramp' && !input.fiatAmount) {
      throw new AdapterError('Honeycoin on-ramp quotes require a fiat amount', PROVIDER, 'fiat_amount_required', 422);
    }
    if (direction === 'offramp' && !input.cryptoAmount) {
      throw new AdapterError(
        'Honeycoin off-ramp quotes require the exact crypto amount the user will send',
        PROVIDER,
        'crypto_amount_required',
        422,
      );
    }

    const from = direction === 'onramp' ? fiatCurrency : token.symbol;
    const to = direction === 'onramp' ? token.symbol : fiatCurrency;
    const sourceAmount = direction === 'onramp' ? input.fiatAmount! : input.cryptoAmount!;
    const rate = this.liveHttp ? await this.liveRate(from, to, sourceAmount) : stubRate(from, to);

    const fiatAmount =
      input.fiatAmount ??
      applyRate(sourceAmount, rate, { decimals: fiatDecimalsValue, asset: fiatCurrency }, 'floor');
    const cryptoAmount =
      input.cryptoAmount ?? applyRate(sourceAmount, rate, { decimals: token.decimals, asset: token.symbol }, 'floor');

    const quote: ProviderQuote = {
      ref: { provider: PROVIDER, id: `hcq_${quoteId(input)}` },
      direction: input.direction,
      fiatAmount,
      cryptoAmount,
      rate,
      fees: [],
      expiresAt: new Date(Date.now() + QUOTE_TTL_MS),
      providerToken: JSON.stringify({
        method: input.method ?? 'momo',
        country,
        chain: requireHoneycoinChain(input.crypto.chain),
      }),
    };
    if (!this.liveHttp) {
      stubQuotes.set(quote.ref.id, quote);
    }
    return quote;
  }

  async createMovement(input: HoneycoinMovementInput): Promise<RampMovement> {
    const existing = [...stubMovements.values()].find(
      (movement) => movement.externalReference === input.externalReference,
    );
    if (existing) {
      return existing;
    }
    return quoteDirection(input.direction) === 'onramp'
      ? this.createOnramp(input)
      : this.createOfframp(input);
  }

  async getMovement(ref: ProviderRef): Promise<RampMovement> {
    if (!this.liveHttp) {
      const existing = stubMovements.get(ref.id);
      if (!existing) {
        throw new AdapterError('Honeycoin movement was not found', PROVIDER, 'not_found', 404);
      }
      return existing;
    }
    const raw = await this.client.request({
      method: 'GET',
      path: honeycoinTransactionPath(ref.id),
      schema: transactionSchema,
    });
    return this.mapTransaction(raw.data);
  }

  async getMovementByExternalReference(externalReference: string): Promise<RampMovement | null> {
    if (!this.liveHttp) {
      return [...stubMovements.values()].find((movement) => movement.externalReference === externalReference) ?? null;
    }
    try {
      const raw = await this.client.request({
        method: 'GET',
        path: honeycoinTransactionPath(externalReference),
        schema: transactionSchema,
      });
      return this.mapTransaction(raw.data);
    } catch (error) {
      if (error instanceof AdapterError && (error.statusCode === 404 || error.statusCode === 400)) {
        return null;
      }
      throw error;
    }
  }

  verifyWebhook(input: WebhookRequest): WebhookVerification {
    return verifyHoneycoinWebhook(input, config.HONEYCOIN_WEBHOOK_SECRET);
  }

  parseWebhook(input: WebhookRequest): ProviderEvent {
    let payload: unknown = input.rawBody;
    try {
      payload = JSON.parse(input.rawBody) as unknown;
    } catch {
      payload = null;
    }
    return parseHoneycoinWebhook(payload);
  }

  webhookEventId(payload: unknown): string | null {
    return webhookEventId(payload);
  }

  async listBanks(country: string): Promise<readonly HoneycoinCatalogBank[]> {
    if (!this.liveHttp) {
      return [
        { code: '01', name: 'Kenya Commercial Bank Limited' },
        { code: '02', name: 'Equity Bank' },
      ];
    }
    const raw = await this.client.request({
      method: 'GET',
      path: '/utilities/banks',
      query: { country: country.toUpperCase() },
      schema: banksSchema,
    });
    return raw.data.map((bank) => ({ code: bank.code ?? String(bank.id ?? ''), name: bank.name }));
  }

  async listMomoOperators(currency?: string): Promise<readonly HoneycoinCatalogOperator[]> {
    if (!this.liveHttp) {
      return [
        { id: 'mpesa', name: 'Kenya M-Pesa', currency: 'KES', country: 'KE' },
        { id: 'mtn', name: 'MTN', currency: currency ?? 'UGX', country: 'UG' },
      ];
    }
    const raw = await this.client.request({
      method: 'GET',
      path: '/utilities/momo/providers',
      query: currency ? { currency: currency.toUpperCase() } : {},
      schema: momoSchema,
    });
    return raw.data.map((operator) => ({
      id: operator.id,
      name: operator.name,
      currency: operator.currency ?? null,
      country: operator.countryCode ?? null,
    }));
  }

  async resolveAccount(input: {
    accountNumber: string;
    currency: string;
    method: string;
    bankCode?: string;
    momoOperator?: string;
  }): Promise<HoneycoinResolvedAccount> {
    if (!this.liveHttp) {
      return { accountId: '8014311', accountName: 'Wayne Industries' };
    }
    const raw = await this.client.request({
      method: 'POST',
      path: '/utilities/account/resolve',
      body: {
        accountNumber: input.accountNumber,
        currency: input.currency.toUpperCase(),
        method: input.method,
        ...(input.bankCode ? { bankCode: input.bankCode } : {}),
        ...(input.momoOperator ? { momoOperator: input.momoOperator } : {}),
      },
      schema: resolveSchema,
    });
    return { accountId: raw.data.accountId ?? null, accountName: raw.data.accountName };
  }

  async listUptime(currency?: string): Promise<readonly HoneycoinUptime[]> {
    if (!this.liveHttp) {
      return [
        {
          currency: currency ?? 'KES',
          overallStatus: 'healthy',
          collectionStatus: 'healthy',
          payoutStatus: 'healthy',
          lastUpdated: new Date().toISOString(),
        },
      ];
    }
    const raw = await this.client.request({
      method: 'GET',
      path: '/status/currencies',
      query: {
        timeframeInHours: '1',
        ...(currency ? { currency: currency.toUpperCase() } : {}),
      },
      schema: uptimeSchema,
    });
    return raw.data.map((row) => ({
      currency: row.currency,
      overallStatus: row.overallStatus,
      collectionStatus: row.collectionStatus ?? null,
      payoutStatus: row.payoutStatus ?? null,
      lastUpdated: row.lastUpdated ?? null,
    }));
  }

  applyStubFill(actionId: string, status: 'successful' | 'failed', txHash?: string, refundTxHash?: string): void {
    const existing = stubMovements.get(actionId);
    if (!existing) {
      return;
    }
    const mapped = mapHoneycoinStatus(status);
    stubMovements.set(actionId, {
      ...existing,
      status: mapped.status,
      providerStatus: status,
      txHash: txHash ?? existing.txHash,
      refundTxHash: refundTxHash ?? existing.refundTxHash,
      failureReason: status === 'failed' ? existing.failureReason ?? 'provider_rejected' : null,
    });
  }

  private async liveRate(from: string, to: string, amount: Money) {
    const raw = await this.client.request({
      method: 'GET',
      path: '/utilities/rates',
      query: { from, to, amount: formatMoney(amount) },
      schema: rateSchema,
    });
    return rateFromHoneycoinJson(raw.data.conversionRate, from, to);
  }

  private async createOnramp(input: HoneycoinMovementInput): Promise<RampMovement> {
    if (!input.destinationAddress) {
      throw new AdapterError('On-ramp requires a destination address', PROVIDER, 'destination_required', 422);
    }
    const meta = this.decodeToken(input.quote.providerToken);
    const method = toOnrampMethod(meta.method ?? 'momo');
    const details = requireChargeDetails(method, input.quote.fiatAmount.asset, input.chargeDetails);

    if (!this.liveHttp) {
      return this.stubCreate(
        input,
        method === 'bank'
          ? bankInstruction({
              amount: input.quote.fiatAmount,
              accountName: 'Honeycoin Collections',
              accountNumber: '1234567890',
              bankName: 'KCB',
              expiresAt: new Date(Date.now() + 3_600_000),
            })
          : method === 'opay'
            ? hostedInstruction('https://checkout.example.com/opay/authorize', new Date(Date.now() + 3_600_000))
            : mobileMoneyInstruction({
                amount: input.quote.fiatAmount,
                phoneNumber: details.phoneNumber ?? '',
                operator: details.momoOperatorId ?? 'mpesa',
                expiresAt: new Date(Date.now() + 3_600_000),
              }),
      );
    }

    const raw = await this.client.request({
      method: 'POST',
      surface: 'crypto',
      path: '/onramp',
      body: {
        senderAmount: toHoneycoinJsonAmount(input.quote.fiatAmount),
        senderCurrency: input.quote.fiatAmount.asset,
        receiverCurrency: input.quote.cryptoAmount.asset,
        chain: requireHoneycoinChain(),
        receiverAddress: input.destinationAddress,
        method,
        chargeDetails: {
          ...(method === 'momo'
            ? { phoneNumber: details.phoneNumber, momoOperatorId: details.momoOperatorId }
            : { email: details.email }),
        },
        externalReference: input.externalReference,
        ...(details.email ? { email: details.email } : {}),
        ...(details.successRedirectUrl ? { successRedirectUrl: details.successRedirectUrl } : {}),
        ...(details.failureRedirectUrl ? { failureRedirectUrl: details.failureRedirectUrl } : {}),
      },
      schema: onrampSchema,
    });

    const instruction = this.onrampInstruction(method, input.quote.fiatAmount, raw.data, details);
    return {
      ref: { provider: PROVIDER, id: raw.data.transactionId },
      externalReference: input.externalReference,
      direction: input.direction,
      status: MovementStatus.Pending,
      fiatAmount: input.quote.fiatAmount,
      cryptoAmount: input.quote.cryptoAmount,
      settledAmount: null,
      instruction,
      txHash: null,
      refundTxHash: null,
      failureReason: null,
      expiresAt: instruction?.expiresAt ?? null,
      providerStatus: raw.data.chargeStatus ?? raw.data.status ?? 'pending',
    };
  }

  private async createOfframp(input: HoneycoinMovementInput): Promise<RampMovement> {
    if (!input.refundAddress) {
      throw new AdapterError(
        'Off-ramp requires refundAddress set to the user wallet',
        PROVIDER,
        'refund_address_required',
        422,
      );
    }
    const meta = this.decodeToken(input.quote.providerToken);
    const destination = toOfframpDestination(meta.method ?? 'momo');
    const payout = requirePayoutMethod(destination, input.payoutMethod);
    const token = settlementToken(input.quote.cryptoAmount.asset, CHAIN_BASE);

    if (!this.liveHttp) {
      const expiresAt = new Date(Date.now() + 3_600_000);
      return this.stubCreate(
        input,
        evmSendInstruction({
          tokenAddress: token.address,
          to: '0x318aa0c46120bb214f7da0d53183d0b1c9be7047',
          amount: input.quote.cryptoAmount,
          expiresAt,
        }),
      );
    }

    const raw = await this.client.request({
      method: 'POST',
      surface: 'crypto',
      path: '/offramp',
      body: {
        senderAmount: toHoneycoinJsonAmount(input.quote.cryptoAmount),
        senderCurrency: input.quote.cryptoAmount.asset,
        receiverCurrency: input.quote.fiatAmount.asset,
        country: meta.country,
        chain: requireHoneycoinChain(),
        destination,
        payoutMethod: payout,
        externalReference: input.externalReference,
        refundAddress: input.refundAddress,
      },
      schema: offrampSchema,
    });
    const expiresAt = parseExpiry(raw.data.expiresAt);
    const expected = moneyFromHoneycoinJson(
      raw.data.expectedAmount,
      token.decimals,
      input.quote.cryptoAmount.asset,
    );
    const sendAmount =
      expected && expected.base === input.quote.cryptoAmount.base ? expected : input.quote.cryptoAmount;
    return {
      ref: { provider: PROVIDER, id: raw.data.transactionId },
      externalReference: input.externalReference,
      direction: input.direction,
      status: MovementStatus.Pending,
      fiatAmount: input.quote.fiatAmount,
      cryptoAmount: input.quote.cryptoAmount,
      settledAmount: null,
      instruction: evmSendInstruction({
        tokenAddress: token.address,
        to: raw.data.address,
        amount: sendAmount,
        expiresAt,
      }),
      txHash: null,
      refundTxHash: null,
      failureReason: null,
      expiresAt,
      providerStatus: 'pending',
    };
  }

  private stubCreate(input: HoneycoinMovementInput, instruction: PaymentInstruction): RampMovement {
    const id = `hc_${createHash('sha256').update(input.idempotencyKey).digest('hex').slice(0, 16)}`;
    const existing = stubMovements.get(id);
    if (existing) {
      return existing;
    }
    const movement: RampMovement = {
      ref: { provider: PROVIDER, id },
      externalReference: input.externalReference,
      direction: input.direction,
      status: MovementStatus.Pending,
      fiatAmount: input.quote.fiatAmount,
      cryptoAmount: input.quote.cryptoAmount,
      settledAmount: null,
      instruction,
      txHash: null,
      refundTxHash: null,
      failureReason: null,
      expiresAt: instruction.expiresAt,
      providerStatus: 'pending',
    };
    stubMovements.set(id, movement);
    return movement;
  }

  private onrampInstruction(
    method: HoneycoinOnrampMethod,
    amount: Money,
    data: z.infer<typeof onrampSchema>['data'],
    details: HoneycoinChargeDetails,
  ): PaymentInstruction | null {
    if (method === 'opay' && data.redirectUrl) {
      return hostedInstruction(data.redirectUrl, null);
    }
    if (method === 'bank' && data.virtualAccount) {
      assertTimeLimitedVirtualAccount(data.virtualAccount.permanent);
      return bankInstruction({
        amount,
        accountName: data.virtualAccount.accountName ?? null,
        accountNumber: data.virtualAccount.accountNumber ?? null,
        bankName: data.virtualAccount.bankName ?? null,
        expiresAt: parseExpiry(data.virtualAccount.expiresAt),
      });
    }
    if (method === 'momo') {
      return mobileMoneyInstruction({
        amount,
        phoneNumber: details.phoneNumber ?? '',
        operator: details.momoOperatorId ?? null,
        expiresAt: null,
      });
    }
    return null;
  }

  private mapTransaction(raw: z.infer<typeof transactionSchema>['data']): RampMovement {
    const type = (raw.type ?? '').toLowerCase();
    const direction = type === 'offramp' ? MovementDirection.CryptoToFiat : MovementDirection.FiatToCrypto;
    const mapped = mapHoneycoinStatus(raw.status ?? raw.chargeStatus);
    const fiatAsset = (
      direction === MovementDirection.FiatToCrypto
        ? (raw.senderCurrency ?? 'KES')
        : (raw.receiverCurrency ?? 'KES')
    ).toUpperCase();
    const cryptoAsset = requireHoneycoinAsset(
      direction === MovementDirection.FiatToCrypto
        ? (raw.receiverCurrency ?? 'USDC')
        : (raw.senderCurrency ?? 'USDC'),
    );
    const fiat = moneyFromHoneycoinJson(
      direction === MovementDirection.FiatToCrypto ? raw.senderAmount ?? raw.amount : raw.receiverAmount,
      fiatDecimals(fiatAsset),
      fiatAsset,
    );
    const crypto = moneyFromHoneycoinJson(
      direction === MovementDirection.FiatToCrypto ? raw.cryptoAmount ?? raw.receiverAmount : raw.senderAmount,
      settlementToken(cryptoAsset).decimals,
      cryptoAsset,
    );
    const zeroFiat = moneyFromHoneycoinJson('0', fiatDecimals(fiatAsset), fiatAsset)!;
    const zeroCrypto = moneyFromHoneycoinJson('0', 6, 'USDC')!;
    return {
      ref: { provider: PROVIDER, id: raw.transactionId },
      externalReference: raw.externalReference ?? null,
      direction,
      status: mapped.status,
      fiatAmount: fiat ?? zeroFiat,
      cryptoAmount: crypto ?? zeroCrypto,
      settledAmount:
        mapped.status === MovementStatus.Confirmed
          ? direction === MovementDirection.FiatToCrypto
            ? crypto
            : fiat
          : null,
      instruction: null,
      txHash: raw.txId ?? null,
      refundTxHash: raw.refundTransactionHash ?? null,
      failureReason: raw.failureReason ?? null,
      expiresAt: parseExpiry(raw.expiresAt),
      providerStatus: raw.status ?? raw.chargeStatus ?? 'unknown',
    };
  }

  private decodeToken(token: string | null): { method: string | null; country: string; chain: string } {
    if (!token) {
      return { method: 'momo', country: 'KE', chain: 'BASE' };
    }
    try {
      return JSON.parse(token) as { method: string | null; country: string; chain: string };
    } catch {
      return { method: 'momo', country: 'KE', chain: 'BASE' };
    }
  }
}

let instance: HoneycoinAdapter | null = null;

export function getHoneycoinAdapter(): HoneycoinAdapter {
  if (!instance) {
    instance = new HoneycoinAdapter();
  }
  return instance;
}

export function resetHoneycoinAdapter(): void {
  instance = null;
  stubQuotes.clear();
  stubMovements.clear();
}

export function stubSettleHoneycoin(
  actionId: string,
  status: 'successful' | 'failed',
  txHash?: string,
  refundTxHash?: string,
): void {
  getHoneycoinAdapter().applyStubFill(actionId, status, txHash, refundTxHash);
}

export { webhookEventId };
