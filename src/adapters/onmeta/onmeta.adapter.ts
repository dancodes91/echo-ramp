/**
 * OnMeta INR corridor: UPI/IMPS in to the user's Privy address on Base, exact
 * USDC send out to OnMeta's deposit address. Never the merchant-wallet float.
 *
 * After on-ramp pay, Echo must POST the UTR or the order sits at fiatPending
 * until the 3-hour expiry. After off-ramp send, Echo must POST the tx hash.
 */
import { createHash, randomUUID } from 'node:crypto';
import { z } from 'zod';

import { config } from '../../config/index.js';
import { useOnmetaLiveHttp } from '../../lib/adapter-mode.js';
import { applyRate, formatMoney } from '../../domain/money.js';
import { CHAIN_BASE } from '../../lib/chains.js';
import {
  MovementDirection,
  MovementStatus,
  VerificationStatus,
  VerificationSubjectType,
} from '../../types/index.js';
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
  KycProvider,
  StartVerificationInput,
  VerificationSession,
  VerificationSnapshot,
} from '../contracts/kyc.provider.js';
import type {
  RampMovement,
  RampMovementInput,
  RampProvider,
  RampQuoteInput,
} from '../contracts/ramp.provider.js';
import { getOnmetaClient, type OnmetaClient } from './onmeta.client.js';
import {
  BUY_QUOTE_TTL_MS,
  CRYPTO_DECIMALS,
  FIAT_CURRENCY,
  FIAT_DECIMALS,
  ORDER_TTL_MS,
  PROVIDER,
  SELL_QUOTE_TTL_MS,
  bankInstruction,
  evmSendInstruction,
  fromOnmetaChain,
  kycWidgetUrl,
  mapOnmetaKyc,
  mapOnmetaStatus,
  moneyFromOnmetaJson,
  onmetaApprovedCapabilities,
  onmetaTxHashAlreadyAccepted,
  onmetaUtrAlreadyAccepted,
  isOnmetaInstrumentVerified,
  parseOnmetaWebhook,
  quoteDirection,
  rateFromOnmetaJson,
  rateFromQuoteAmounts,
  requireOnmetaAsset,
  requireOnmetaChain,
  requireOnmetaFiat,
  requirePaymentMode,
  settlementToken,
  stubRate,
  toOnmetaJsonAmount,
  upiInstruction,
  verifyOnmetaWebhook,
  webhookEventId,
  type OnmetaPaymentMode,
} from './onmeta-map.js';

const envelope = <T extends z.ZodTypeAny>(data: T) =>
  z
    .object({
      success: z.boolean().optional(),
      data,
      error: z.unknown().optional(),
      message: z.string().optional(),
    })
    .passthrough();

const buyQuoteSchema = envelope(
  z
    .object({
      receivedTokens: z.union([z.string(), z.number()]).optional(),
      conversionRate: z.union([z.string(), z.number()]).optional(),
      quote: z.union([z.string(), z.number()]).optional(),
    })
    .passthrough(),
);

const sellQuoteSchema = envelope(
  z
    .object({
      fiatAmount: z.union([z.string(), z.number()]).optional(),
      receivedFiat: z.union([z.string(), z.number()]).optional(),
      conversionRate: z.union([z.string(), z.number()]).optional(),
    })
    .passthrough(),
);

const onrampCreateSchema = envelope(
  z
    .object({
      orderId: z.string().min(1),
      paymentDetails: z
        .object({
          accountName: z.string().optional(),
          accountNumber: z.string().optional(),
          ifsc: z.string().optional(),
          bankName: z.string().optional(),
          upiCode: z.string().optional(),
          upiName: z.string().optional(),
          reference: z.string().optional(),
        })
        .passthrough()
        .optional(),
      redirect_actions: z
        .object({
          qr_checkout_string: z.string().optional(),
          deepLinks: z
            .array(z.object({ name: z.string(), url: z.string() }).passthrough())
            .optional(),
        })
        .passthrough()
        .optional(),
    })
    .passthrough(),
);

const offrampCreateSchema = envelope(
  z
    .object({
      orderId: z.string().min(1),
      receiverWalletAddress: z.string().optional(),
      depositAddress: z.string().optional(),
      sellTokenAmount: z.union([z.string(), z.number()]).optional(),
    })
    .passthrough(),
);

const orderStatusSchema = envelope(
  z
    .object({
      orderId: z.string().optional(),
      status: z.string(),
      reason: z.string().optional().nullable(),
      transactionHash: z.string().optional().nullable(),
      txnHash: z.string().optional().nullable(),
      transferredAmount: z.union([z.string(), z.number()]).optional(),
      transferredAmountWei: z.string().optional(),
      fiat: z.union([z.string(), z.number()]).optional(),
      currency: z.string().optional(),
      buyTokenSymbol: z.string().optional(),
      sellTokenSymbol: z.string().optional(),
      receiverWalletAddress: z.string().optional(),
      chainId: z.number().optional(),
      metaData: z.record(z.unknown()).optional().nullable(),
      customer: z
        .object({
          email: z.string().optional(),
        })
        .passthrough()
        .optional(),
    })
    .passthrough(),
);

const historySchema = envelope(
  z.array(
    z
      .object({
        orderId: z.string(),
        status: z.string().optional(),
        metaData: z.record(z.unknown()).optional().nullable(),
      })
      .passthrough(),
  ),
);

const kycStatusSchema = envelope(
  z.object({
    isKycVerified: z.union([z.string(), z.boolean()]),
    isPartialKyc: z.union([z.string(), z.boolean()]).optional(),
  }),
);

const bankLinkSchema = envelope(
  z
    .object({
      referenceNumber: z.string().optional(),
      bankStatus: z.string().optional(),
      status: z.string().optional(),
      reason: z.string().optional(),
    })
    .passthrough(),
);

const bankListSchema = envelope(
  z.array(
    z
      .object({
        accountNumber: z.string(),
        ifsc: z.string().optional(),
        referenceNumber: z.string().optional(),
        status: z.string().optional(),
        verificationName: z.string().optional(),
      })
      .passthrough(),
  ),
);

const upiLinkSchema = envelope(
  z.object({
    referenceId: z.string().optional(),
    status: z.string().optional(),
  }),
);

const upiListSchema = envelope(
  z.array(
    z
      .object({
        referenceId: z.string().optional(),
        upiId: z.string(),
        name: z.string().optional(),
        status: z.string().optional(),
      })
      .passthrough(),
  ),
);

const limitSchema = envelope(
  z.object({
    userLimit: z.union([z.string(), z.number()]),
    remainingAmount: z.union([z.string(), z.number()]),
  }),
);

const currenciesSchema = envelope(
  z.array(
    z
      .object({
        currencyCode: z.string(),
        paymentModes: z
          .array(z.object({ code: z.string() }).passthrough())
          .optional(),
      })
      .passthrough(),
  ),
);

const okSchema = envelope(z.unknown().optional());

export interface OnmetaBankDetails {
  readonly accountNumber: string;
  readonly ifsc: string;
  readonly accountName?: string;
}

export interface OnmetaUpiDetails {
  readonly upiId: string;
  readonly name?: string;
}

export interface OnmetaMovementInput extends RampMovementInput {
  readonly paymentMode?: OnmetaPaymentMode;
  readonly bankDetails?: OnmetaBankDetails;
  readonly upi?: OnmetaUpiDetails;
}

export interface OnmetaBankAccount {
  readonly accountNumber: string;
  readonly ifsc: string | null;
  readonly referenceNumber: string | null;
  readonly status: string;
  readonly holderName: string | null;
}

export interface OnmetaUpiAccount {
  readonly upiId: string;
  readonly referenceId: string | null;
  readonly name: string | null;
  readonly status: string;
}

export interface OnmetaLimits {
  readonly userLimit: string;
  readonly remainingAmount: string;
}

interface QuoteTokenPayload {
  readonly estimateId: string | null;
  readonly email: string;
  readonly method: OnmetaPaymentMode;
}

const HISTORY_PAGE_CAP = 5;

const stubQuotes = new Map<string, ProviderQuote>();
const stubMovements = new Map<string, RampMovement>();
const stubKyc = new Map<string, { verified: boolean; partial: boolean }>();
const stubBanks = new Map<string, OnmetaBankAccount[]>();
const stubUpis = new Map<string, OnmetaUpiAccount[]>();

function quoteId(input: RampQuoteInput): string {
  const amount = input.fiatAmount ?? input.cryptoAmount;
  return createHash('sha256')
    .update(
      [
        input.direction,
        input.fiatCurrency,
        input.crypto.asset,
        amount ? formatMoney(amount) : '0',
        input.subject?.id ?? '',
        input.method ?? '',
      ].join('|'),
    )
    .digest('hex')
    .slice(0, 24);
}

function decodeQuoteToken(token: string | null): QuoteTokenPayload {
  if (!token) {
    return { estimateId: null, email: '', method: 'INR_UPI' };
  }
  try {
    const parsed = JSON.parse(token) as QuoteTokenPayload;
    if (parsed && typeof parsed === 'object') {
      return {
        estimateId: typeof parsed.estimateId === 'string' ? parsed.estimateId : null,
        email: typeof parsed.email === 'string' ? parsed.email : '',
        method: parsed.method === 'INR_IMPS' ? 'INR_IMPS' : 'INR_UPI',
      };
    }
  } catch {
    return { estimateId: token, email: '', method: 'INR_UPI' };
  }
  return { estimateId: token, email: '', method: 'INR_UPI' };
}

function isTrue(value: string | boolean | null | undefined): boolean {
  return value === true || value === 'true';
}

export class OnmetaAdapter implements RampProvider, KycProvider {
  readonly provider = PROVIDER;

  constructor(
    private readonly client: OnmetaClient = getOnmetaClient(),
    private readonly liveHttp = useOnmetaLiveHttp(),
  ) {}

  async quote(input: RampQuoteInput): Promise<ProviderQuote> {
    requireOnmetaChain(input.crypto.chain);
    const token = settlementToken(requireOnmetaAsset(input.crypto.asset), input.crypto.chain);
    const fiatCurrency = requireOnmetaFiat(input.fiatCurrency);
    const direction = quoteDirection(input.direction);
    const email = input.subject?.id;
    if (!email) {
      throw new AdapterError('OnMeta quotes require the user email', PROVIDER, 'email_required', 422);
    }
    const method = requirePaymentMode(input.method);
    if (direction === 'onramp' && !input.fiatAmount) {
      throw new AdapterError('OnMeta on-ramp quotes require an INR amount', PROVIDER, 'fiat_amount_required', 422);
    }
    if (direction === 'offramp' && !input.cryptoAmount) {
      throw new AdapterError(
        'OnMeta off-ramp quotes require the USDC amount the user will send',
        PROVIDER,
        'crypto_amount_required',
        422,
      );
    }

    if (!this.liveHttp) {
      const from = direction === 'onramp' ? fiatCurrency : token.symbol;
      const to = direction === 'onramp' ? token.symbol : fiatCurrency;
      const sourceAmount = direction === 'onramp' ? input.fiatAmount! : input.cryptoAmount!;
      const rate = stubRate(from, to);
      const fiatAmount =
        input.fiatAmount ??
        applyRate(sourceAmount, rate, { decimals: FIAT_DECIMALS, asset: fiatCurrency }, 'floor');
      const cryptoAmount =
        input.cryptoAmount ??
        applyRate(sourceAmount, rate, { decimals: token.decimals, asset: token.symbol }, 'floor');
      const quote: ProviderQuote = {
        ref: { provider: PROVIDER, id: `omq_${quoteId(input)}` },
        direction: input.direction,
        fiatAmount,
        cryptoAmount,
        rate,
        fees: [],
        expiresAt: new Date(Date.now() + (direction === 'offramp' ? SELL_QUOTE_TTL_MS : BUY_QUOTE_TTL_MS)),
        providerToken: JSON.stringify({ estimateId: `stub-${quoteId(input)}`, email, method }),
      };
      stubQuotes.set(quote.ref.id, quote);
      return quote;
    }

    if (direction === 'onramp') {
      const raw = await this.client.request({
        method: 'POST',
        path: '/v1/quote/buy',
        email,
        body: {
          apikey: config.ONMETA_API_KEY,
          buyTokenSymbol: token.symbol,
          buyTokenAddress: token.address,
          chainId: requireOnmetaChain(input.crypto.chain),
          fiatAmount: toOnmetaJsonAmount(input.fiatAmount!),
          fiatCurrency: 'inr',
          paymentMode: method,
        },
        schema: buyQuoteSchema,
      });
      const crypto =
        moneyFromOnmetaJson(raw.data.receivedTokens, token.decimals, token.symbol) ??
        moneyFromOnmetaJson(raw.data.quote, token.decimals, token.symbol);
      if (!crypto) {
        throw new AdapterError('OnMeta buy quote omitted a token amount', PROVIDER, 'schema_mismatch', 502);
      }
      const fiat = input.fiatAmount!;
      return {
        ref: { provider: PROVIDER, id: `omq_${quoteId(input)}` },
        direction: input.direction,
        fiatAmount: fiat,
        cryptoAmount: crypto,
        rate: raw.data.conversionRate
          ? rateFromOnmetaJson(raw.data.conversionRate, fiatCurrency, token.symbol)
          : rateFromQuoteAmounts(fiat, crypto),
        fees: [],
        expiresAt: new Date(Date.now() + BUY_QUOTE_TTL_MS),
        providerToken: JSON.stringify({ estimateId: null, email, method }),
      };
    }

    const raw = await this.client.request({
      method: 'POST',
      path: '/v1/quote/sell',
      email,
      body: {
        apikey: config.ONMETA_API_KEY,
        sellTokenSymbol: token.symbol,
        sellTokenAddress: token.address,
        chainId: requireOnmetaChain(input.crypto.chain),
        sellTokenAmount: toOnmetaJsonAmount(input.cryptoAmount!),
        fiatCurrency: 'inr',
      },
      schema: sellQuoteSchema,
    });
    const fiat =
      moneyFromOnmetaJson(raw.data.receivedFiat ?? raw.data.fiatAmount, FIAT_DECIMALS, fiatCurrency);
    if (!fiat) {
      throw new AdapterError('OnMeta sell quote omitted a fiat amount', PROVIDER, 'schema_mismatch', 502);
    }
    const crypto = input.cryptoAmount!;
    return {
      ref: { provider: PROVIDER, id: `omq_${quoteId(input)}` },
      direction: input.direction,
      fiatAmount: fiat,
      cryptoAmount: crypto,
      rate: raw.data.conversionRate
        ? rateFromOnmetaJson(raw.data.conversionRate, token.symbol, fiatCurrency)
        : rateFromQuoteAmounts(crypto, fiat),
      fees: [],
      expiresAt: new Date(Date.now() + SELL_QUOTE_TTL_MS),
      providerToken: JSON.stringify({ estimateId: null, email, method }),
    };
  }

  async createMovement(input: OnmetaMovementInput): Promise<RampMovement> {
    const existing = [...stubMovements.values()].find(
      (movement) => movement.externalReference === input.externalReference,
    );
    if (existing) {
      return existing;
    }
    await this.ensureVerifiedInstrument(input);
    return quoteDirection(input.direction) === 'onramp'
      ? this.createOnramp(input)
      : this.createOfframp(input);
  }

  async getMovement(ref: ProviderRef, email?: string): Promise<RampMovement> {
    if (email) {
      this.rememberEmail(ref.id, email);
    }
    if (!this.liveHttp) {
      const existing = stubMovements.get(ref.id);
      if (!existing) {
        throw new AdapterError('OnMeta order was not found', PROVIDER, 'not_found', 404);
      }
      return existing;
    }
    const resolvedEmail = this.emailFromCache(ref.id);
    if (!resolvedEmail) {
      throw new AdapterError(
        'OnMeta order status requires the user email used at login',
        PROVIDER,
        'email_required',
        422,
      );
    }
    const raw = await this.client.request({
      method: 'POST',
      path: '/v1/orders/status',
      email: resolvedEmail,
      body: { orderId: ref.id },
      schema: orderStatusSchema,
    });
    const customerEmail = raw.data.customer?.email;
    if (customerEmail) {
      this.rememberEmail(raw.data.orderId ?? ref.id, customerEmail);
    }
    return this.mapStatus(raw.data, MovementDirection.FiatToCrypto);
  }

  async getMovementByExternalReference(
    externalReference: string,
    email?: string,
  ): Promise<RampMovement | null> {
    if (!this.liveHttp) {
      return [...stubMovements.values()].find((movement) => movement.externalReference === externalReference) ?? null;
    }
    if (!email) {
      return null;
    }
    for (let skip = 0; skip < HISTORY_PAGE_CAP; skip += 1) {
      const raw = await this.client.request({
        method: 'GET',
        path: `/v1/orders/${skip}`,
        email,
        schema: historySchema,
      });
      const match = raw.data.find((row) => {
        const meta = row.metaData ?? {};
        return meta.echo_external_ref === externalReference;
      });
      if (match) {
        return this.getMovement({ provider: PROVIDER, id: match.orderId }, email);
      }
      if (raw.data.length === 0) {
        break;
      }
    }
    return null;
  }

  async attachUserPayment(input: {
    readonly ref: ProviderRef;
    readonly txHash?: string;
    readonly paymentReference?: string;
  }): Promise<RampMovement> {
    if (!this.liveHttp) {
      const existing = stubMovements.get(input.ref.id);
      if (!existing) {
        throw new AdapterError('OnMeta order was not found', PROVIDER, 'not_found', 404);
      }
      if (input.paymentReference && onmetaUtrAlreadyAccepted(existing.providerStatus)) {
        return existing;
      }
      if (input.txHash && onmetaTxHashAlreadyAccepted(existing.providerStatus)) {
        return existing;
      }
      const next: RampMovement = {
        ...existing,
        status: MovementStatus.Submitted,
        providerStatus: existing.direction === MovementDirection.FiatToCrypto ? 'fiatReceived' : 'fiatPending',
        txHash: input.txHash ?? existing.txHash,
      };
      stubMovements.set(input.ref.id, next);
      return next;
    }

    const current = await this.getMovement(input.ref);
    const skipUtr = Boolean(input.paymentReference) && onmetaUtrAlreadyAccepted(current.providerStatus);
    const skipHash = Boolean(input.txHash) && onmetaTxHashAlreadyAccepted(current.providerStatus);
    if (skipUtr && (!input.txHash || skipHash)) {
      return current;
    }
    if (skipHash && !input.paymentReference) {
      return current;
    }

    try {
      if (input.paymentReference && !skipUtr) {
        await this.client.request({
          method: 'POST',
          path: '/v1/orders/utr',
          email: this.emailFromCache(input.ref.id),
          body: { orderId: input.ref.id, utr: input.paymentReference },
          schema: okSchema,
        });
      }
      if (input.txHash && !skipHash) {
        await this.client.request({
          method: 'POST',
          path: '/v1/offramp/orders/txnhash',
          email: this.emailFromCache(input.ref.id),
          body: { orderId: input.ref.id, txnHash: input.txHash },
          schema: okSchema,
        });
      }
    } catch (error) {
      const after = await this.getMovement(input.ref).catch(() => current);
      if (
        (input.paymentReference && onmetaUtrAlreadyAccepted(after.providerStatus)) ||
        (input.txHash && onmetaTxHashAlreadyAccepted(after.providerStatus))
      ) {
        return after;
      }
      throw error;
    }
    return this.getMovement(input.ref);
  }

  async verifyWebhook(input: WebhookRequest): Promise<WebhookVerification> {
    return verifyOnmetaWebhook(input, config.ONMETA_WEBHOOK_SECRET ?? config.ONMETA_API_SECRET);
  }

  parseWebhook(input: WebhookRequest): ProviderEvent {
    let payload: unknown = input.rawBody;
    try {
      payload = JSON.parse(input.rawBody) as unknown;
    } catch {
      payload = null;
    }
    return parseOnmetaWebhook(payload);
  }

  webhookEventId(payload: unknown): string | null {
    return webhookEventId(payload);
  }

  async startVerification(input: StartVerificationInput): Promise<VerificationSession> {
    const email = (input.email ?? input.subjectId).trim().toLowerCase();
    if (!email.includes('@')) {
      throw new AdapterError('OnMeta KYC requires the user email', PROVIDER, 'email_required', 422);
    }
    if (!this.liveHttp) {
      stubKyc.set(email, { verified: false, partial: true });
    } else {
      await this.client.login(email);
    }
    const apiKey = config.ONMETA_API_KEY ?? 'stub-onmeta-key';
    return {
      subject: { provider: PROVIDER, id: email },
      status: VerificationStatus.Pending,
      hostedUrl: kycWidgetUrl({
        apiBaseUrl: config.ONMETA_API_BASE_URL,
        widgetBaseUrl: config.ONMETA_KYC_WIDGET_BASE_URL,
        apiKey,
        email,
        redirectUrl: input.redirectUrl,
      }),
      expiresAt: null,
    };
  }

  async getVerification(subject: ProviderRef): Promise<VerificationSnapshot> {
    const email = subject.id.trim().toLowerCase();
    if (!this.liveHttp) {
      const cached = stubKyc.get(email);
      const mapped = mapOnmetaKyc(undefined, cached?.verified ?? false);
      return {
        subject: { provider: PROVIDER, id: email },
        subjectType: VerificationSubjectType.Individual,
        status: cached?.partial && !cached.verified ? VerificationStatus.Pending : mapped.status,
        capabilities: mapped.status === VerificationStatus.Approved ? onmetaApprovedCapabilities() : [],
        outstandingRequirements:
          mapped.status === VerificationStatus.Approved ? [] : ['Complete OnMeta KYC (PAN, Aadhaar, liveness)'],
        rejectionReason: null,
        retryable: true,
        expiresAt: null,
        providerStatus: cached?.verified ? 'verified' : cached?.partial ? 'partial' : 'not_started',
      };
    }
    const raw = await this.client.request({
      method: 'POST',
      path: '/v1/users/kyc-status',
      email,
      body: { email },
      schema: kycStatusSchema,
    });
    const mapped = mapOnmetaKyc(undefined, raw.data.isKycVerified);
    const partial = isTrue(raw.data.isPartialKyc);
    return {
      subject: { provider: PROVIDER, id: email },
      subjectType: VerificationSubjectType.Individual,
      status: mapped.status === VerificationStatus.Approved
        ? VerificationStatus.Approved
        : partial
          ? VerificationStatus.Pending
          : VerificationStatus.NotStarted,
      capabilities: mapped.status === VerificationStatus.Approved ? onmetaApprovedCapabilities() : [],
      outstandingRequirements:
        mapped.status === VerificationStatus.Approved ? [] : ['Complete OnMeta KYC (PAN, Aadhaar, liveness)'],
      rejectionReason: null,
      retryable: true,
      expiresAt: null,
      providerStatus: isTrue(raw.data.isKycVerified) ? 'verified' : partial ? 'partial' : 'not_started',
    };
  }

  applyStubKyc(email: string, verified: boolean): void {
    stubKyc.set(email.trim().toLowerCase(), { verified, partial: true });
  }

  async linkBank(email: string, details: OnmetaBankDetails): Promise<OnmetaBankAccount> {
    const key = email.trim().toLowerCase();
    if (!this.liveHttp) {
      const row: OnmetaBankAccount = {
        accountNumber: details.accountNumber.replace(/\d(?=\d{4})/g, 'X'),
        ifsc: details.ifsc,
        referenceNumber: `bank_${randomUUID()}`,
        status: 'SUCCESS',
        holderName: details.accountName ?? 'Stub Holder',
      };
      stubBanks.set(key, [...(stubBanks.get(key) ?? []), row]);
      return row;
    }
    const raw = await this.client.request({
      method: 'POST',
      path: '/v1/users/account-link',
      email: key,
      body: { bankDetails: { accountNumber: details.accountNumber, ifsc: details.ifsc } },
      schema: bankLinkSchema,
    });
    return {
      accountNumber: details.accountNumber.replace(/\d(?=\d{4})/g, 'X'),
      ifsc: details.ifsc,
      referenceNumber: raw.data.referenceNumber ?? null,
      status: raw.data.bankStatus ?? raw.data.status ?? 'PENDING',
      holderName: details.accountName ?? null,
    };
  }

  async listBanks(email: string): Promise<readonly OnmetaBankAccount[]> {
    const key = email.trim().toLowerCase();
    if (!this.liveHttp) {
      return stubBanks.get(key) ?? [];
    }
    const raw = await this.client.request({
      method: 'GET',
      path: '/v1/users/bank/fetch',
      email: key,
      schema: bankListSchema,
    });
    return raw.data.map((row) => ({
      accountNumber: row.accountNumber,
      ifsc: row.ifsc ?? null,
      referenceNumber: row.referenceNumber ?? null,
      status: row.status ?? 'UNKNOWN',
      holderName: row.verificationName ?? null,
    }));
  }

  async linkUpi(email: string, details: OnmetaUpiDetails): Promise<OnmetaUpiAccount> {
    const key = email.trim().toLowerCase();
    if (!this.liveHttp) {
      const row: OnmetaUpiAccount = {
        upiId: details.upiId,
        referenceId: `upi_${randomUUID()}`,
        name: details.name ?? null,
        status: 'SUCCESS',
      };
      stubUpis.set(key, [...(stubUpis.get(key) ?? []), row]);
      return row;
    }
    const raw = await this.client.request({
      method: 'POST',
      path: '/v1/users/upi-link',
      email: key,
      body: { email: key, upiId: details.upiId, ...(details.name ? { name: details.name } : {}) },
      schema: upiLinkSchema,
    });
    return {
      upiId: details.upiId,
      referenceId: raw.data.referenceId ?? null,
      name: details.name ?? null,
      status: raw.data.status ?? 'PENDING',
    };
  }

  async listUpis(email: string): Promise<readonly OnmetaUpiAccount[]> {
    const key = email.trim().toLowerCase();
    if (!this.liveHttp) {
      return stubUpis.get(key) ?? [];
    }
    const raw = await this.client.request({
      method: 'GET',
      path: '/v1/users/upi/fetch',
      email: key,
      schema: upiListSchema,
    });
    return raw.data.map((row) => ({
      upiId: row.upiId,
      referenceId: row.referenceId ?? null,
      name: row.name ?? null,
      status: row.status ?? 'UNKNOWN',
    }));
  }

  async userLimits(email: string): Promise<OnmetaLimits> {
    if (!this.liveHttp) {
      return { userLimit: '20000.00', remainingAmount: '20000.00' };
    }
    const raw = await this.client.request({
      method: 'GET',
      path: '/v1/users/limit',
      email,
      schema: limitSchema,
    });
    const limit = moneyFromOnmetaJson(raw.data.userLimit, FIAT_DECIMALS, FIAT_CURRENCY);
    const remaining = moneyFromOnmetaJson(raw.data.remainingAmount, FIAT_DECIMALS, FIAT_CURRENCY);
    return {
      userLimit: limit ? formatMoney(limit) : '0.00',
      remainingAmount: remaining ? formatMoney(remaining) : '0.00',
    };
  }

  async listCurrencies(): Promise<readonly { currency: string; paymentModes: readonly string[] }[]> {
    if (!this.liveHttp) {
      return [{ currency: 'INR', paymentModes: ['INR_UPI', 'INR_IMPS'] }];
    }
    const raw = await this.client.request({
      method: 'GET',
      path: '/v1/orders/currencies',
      anonymous: true,
      schema: currenciesSchema,
    });
    return raw.data.map((row) => ({
      currency: row.currencyCode,
      paymentModes: (row.paymentModes ?? []).map((mode) => mode.code),
    }));
  }

  applyStubFill(
    orderId: string,
    status: 'completed' | 'expired' | 'cancelled' | 'fiatPending' | 'cryptoInit' | 'fiatReceived',
    txHash?: string,
  ): void {
    const existing = stubMovements.get(orderId);
    if (!existing) {
      return;
    }
    const mapped = mapOnmetaStatus(status, existing.direction);
    stubMovements.set(orderId, {
      ...existing,
      status: mapped.status,
      providerStatus: status,
      txHash: txHash ?? existing.txHash,
      settledAmount: status === 'completed' ? existing.cryptoAmount : existing.settledAmount,
    });
  }

  rememberEmail(orderId: string, email: string): void {
    orderEmails.set(orderId, email.trim().toLowerCase());
  }

  private async ensureVerifiedInstrument(input: OnmetaMovementInput): Promise<void> {
    const email = input.subject.id.trim().toLowerCase();
    const meta = decodeQuoteToken(input.quote.providerToken);
    const mode = requirePaymentMode(input.paymentMode ?? meta.method);
    if (input.upi) {
      await this.linkUpi(email, input.upi);
    }
    if (input.bankDetails) {
      await this.linkBank(email, input.bankDetails);
    }
    const offramp = quoteDirection(input.direction) === 'offramp';
    if (offramp || mode === 'INR_IMPS') {
      const banks = await this.listBanks(email);
      if (!banks.some((row) => isOnmetaInstrumentVerified(row.status))) {
        throw new AdapterError(
          'Link an INR bank account and wait for penny-drop SUCCESS before this OnMeta order',
          PROVIDER,
          'instrument_required',
          422,
        );
      }
      return;
    }
    const upis = await this.listUpis(email);
    if (!upis.some((row) => isOnmetaInstrumentVerified(row.status))) {
      throw new AdapterError(
        'Link a UPI ID and wait for penny-drop SUCCESS before this OnMeta UPI order',
        PROVIDER,
        'instrument_required',
        422,
      );
    }
  }

  private async createOnramp(input: OnmetaMovementInput): Promise<RampMovement> {
    if (!input.destinationAddress) {
      throw new AdapterError('On-ramp requires the Privy wallet address', PROVIDER, 'destination_required', 422);
    }
    const meta = decodeQuoteToken(input.quote.providerToken);
    const expiresAt = new Date(Date.now() + ORDER_TTL_MS);
    const method = input.paymentMode ?? meta.method;

    if (!this.liveHttp) {
      const instruction =
        method === 'INR_UPI'
          ? upiInstruction({
              amount: input.quote.fiatAmount,
              upiCode: 'onmeta@stub',
              expiresAt,
            })
          : bankInstruction({
              amount: input.quote.fiatAmount,
              accountName: 'OnMeta Collection',
              accountNumber: '096110100000097',
              bankName: 'Nkgsb',
              ifsc: 'NKGS0000096',
              reference: input.externalReference,
              expiresAt,
            });
      return this.stubCreate(input, instruction, expiresAt, MovementStatus.Pending, 'fiatPending');
    }

    const raw = await this.client.request({
      method: 'POST',
      path: '/v1/orders/create',
      email: meta.email,
      body: {
        buyTokenSymbol: input.quote.cryptoAmount.asset,
        buyTokenAddress: settlementToken(input.quote.cryptoAmount.asset).address,
        chainId: requireOnmetaChain(CHAIN_BASE),
        fiatAmount: toOnmetaJsonAmount(input.quote.fiatAmount),
        fiatCurrency: 'inr',
        paymentMode: method,
        receiverAddress: input.destinationAddress,
        metaData: { echo_external_ref: input.externalReference },
        ...(method === 'INR_UPI' && input.upi
          ? { upiId: { upiId: input.upi.upiId, name: input.upi.name } }
          : {}),
        ...(method === 'INR_IMPS' && input.bankDetails
          ? {
              bankDetails: {
                accountNumber: input.bankDetails.accountNumber,
                ifsc: input.bankDetails.ifsc,
                accountName: input.bankDetails.accountName,
              },
            }
          : {}),
      },
      schema: onrampCreateSchema,
    });
    this.rememberEmail(raw.data.orderId, meta.email);
    const pay = raw.data.paymentDetails;
    const qr = raw.data.redirect_actions?.qr_checkout_string;
    const instruction =
      method === 'INR_UPI'
        ? upiInstruction({
            amount: input.quote.fiatAmount,
            upiCode: qr || pay?.upiCode || null,
            deepLinks: raw.data.redirect_actions?.deepLinks?.map((link) => ({
              name: link.name,
              url: link.url,
            })),
            expiresAt,
          })
        : bankInstruction({
            amount: input.quote.fiatAmount,
            accountName: pay?.accountName ?? null,
            accountNumber: pay?.accountNumber ?? null,
            bankName: pay?.bankName ?? null,
            ifsc: pay?.ifsc ?? null,
            reference: pay?.reference ?? input.externalReference,
            expiresAt,
          });
    return {
      ref: { provider: PROVIDER, id: raw.data.orderId },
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
      expiresAt,
      providerStatus: 'fiatPending',
    };
  }

  private async createOfframp(input: OnmetaMovementInput): Promise<RampMovement> {
    const wallet = input.refundAddress ?? input.destinationAddress;
    if (!wallet) {
      throw new AdapterError('Off-ramp requires the Privy sender wallet', PROVIDER, 'wallet_required', 422);
    }
    const meta = decodeQuoteToken(input.quote.providerToken);
    const expiresAt = new Date(Date.now() + ORDER_TTL_MS);
    const token = settlementToken(input.quote.cryptoAmount.asset);

    if (!this.liveHttp) {
      return this.stubCreate(
        input,
        evmSendInstruction({
          tokenAddress: token.address,
          to: '0x0nmeta0000000000000000000000000000000a11',
          amount: input.quote.cryptoAmount,
          expiresAt,
        }),
        expiresAt,
        MovementStatus.Pending,
        'cryptoInit',
      );
    }

    const raw = await this.client.request({
      method: 'POST',
      path: '/v1/offramp/orders/create',
      email: meta.email,
      body: {
        sellTokenSymbol: token.symbol,
        sellTokenAddress: token.address,
        chainId: requireOnmetaChain(CHAIN_BASE),
        sellTokenAmount: toOnmetaJsonAmount(input.quote.cryptoAmount),
        fiatCurrency: 'inr',
        senderWalletAddress: wallet,
        metaData: { echo_external_ref: input.externalReference },
        ...(input.bankDetails
          ? {
              bankDetails: {
                accountNumber: input.bankDetails.accountNumber,
                ifsc: input.bankDetails.ifsc,
              },
            }
          : {}),
      },
      schema: offrampCreateSchema,
    });
    this.rememberEmail(raw.data.orderId, meta.email);
    const to = raw.data.receiverWalletAddress ?? raw.data.depositAddress;
    if (!to) {
      throw new AdapterError('OnMeta off-ramp omitted a deposit address', PROVIDER, 'schema_mismatch', 502);
    }
    return {
      ref: { provider: PROVIDER, id: raw.data.orderId },
      externalReference: input.externalReference,
      direction: input.direction,
      status: MovementStatus.Pending,
      fiatAmount: input.quote.fiatAmount,
      cryptoAmount: input.quote.cryptoAmount,
      settledAmount: null,
      instruction: evmSendInstruction({
        tokenAddress: token.address,
        to,
        amount: input.quote.cryptoAmount,
        expiresAt,
      }),
      txHash: null,
      refundTxHash: null,
      failureReason: null,
      expiresAt,
      providerStatus: 'cryptoInit',
    };
  }

  private stubCreate(
    input: OnmetaMovementInput,
    instruction: PaymentInstruction,
    expiresAt: Date,
    status: MovementStatus,
    providerStatus: string,
  ): RampMovement {
    const id = `omt_${createHash('sha256').update(input.externalReference).digest('hex').slice(0, 24)}`;
    const movement: RampMovement = {
      ref: { provider: PROVIDER, id },
      externalReference: input.externalReference,
      direction: input.direction,
      status,
      fiatAmount: input.quote.fiatAmount,
      cryptoAmount: input.quote.cryptoAmount,
      settledAmount: null,
      instruction,
      txHash: null,
      refundTxHash: null,
      failureReason: null,
      expiresAt,
      providerStatus,
    };
    stubMovements.set(id, movement);
    const email = decodeQuoteToken(input.quote.providerToken).email;
    if (email) {
      this.rememberEmail(id, email);
    }
    return movement;
  }

  private mapStatus(
    raw: z.infer<typeof orderStatusSchema>['data'],
    fallbackDirection: MovementDirection,
  ): RampMovement {
    const direction = raw.sellTokenSymbol
      ? MovementDirection.CryptoToFiat
      : raw.buyTokenSymbol
        ? MovementDirection.FiatToCrypto
        : fallbackDirection;
    const mapped = mapOnmetaStatus(raw.status, direction);
    const fiat =
      moneyFromOnmetaJson(raw.fiat, FIAT_DECIMALS, FIAT_CURRENCY) ??
      moneyFromOnmetaJson('0', FIAT_DECIMALS, FIAT_CURRENCY)!;
    const crypto =
      moneyFromOnmetaJson(raw.transferredAmount, CRYPTO_DECIMALS, raw.buyTokenSymbol ?? raw.sellTokenSymbol ?? 'USDC') ??
      moneyFromOnmetaJson('0', CRYPTO_DECIMALS, 'USDC')!;
    const meta = raw.metaData ?? {};
    if (raw.chainId) {
      fromOnmetaChain(raw.chainId);
    }
    return {
      ref: { provider: PROVIDER, id: raw.orderId ?? 'unknown' },
      externalReference: typeof meta.echo_external_ref === 'string' ? meta.echo_external_ref : null,
      direction,
      status: mapped.status,
      fiatAmount: fiat,
      cryptoAmount: crypto,
      settledAmount: mapped.status === MovementStatus.Confirmed ? crypto : null,
      instruction: null,
      txHash: raw.transactionHash || raw.txnHash || null,
      refundTxHash: null,
      failureReason: raw.reason || null,
      expiresAt: null,
      providerStatus: raw.status,
    };
  }

  private emailFromCache(orderId: string): string | undefined {
    return orderEmails.get(orderId);
  }
}

const orderEmails = new Map<string, string>();

let instance: OnmetaAdapter | null = null;

export function getOnmetaAdapter(): OnmetaAdapter {
  if (!instance) {
    instance = new OnmetaAdapter();
  }
  return instance;
}

export function resetOnmetaAdapter(): void {
  instance = null;
  stubQuotes.clear();
  stubMovements.clear();
  stubKyc.clear();
  stubBanks.clear();
  stubUpis.clear();
  orderEmails.clear();
}

export function stubSettleOnmeta(
  orderId: string,
  status: 'completed' | 'expired' | 'cancelled' | 'fiatPending' | 'cryptoInit' | 'fiatReceived',
  txHash?: string,
): void {
  getOnmetaAdapter().applyStubFill(orderId, status, txHash);
}

export function stubApproveOnmetaKyc(email: string): void {
  getOnmetaAdapter().applyStubKyc(email, true);
}
