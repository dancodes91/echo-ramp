/**
 * Avenia LATAM corridor: PIX in to the user's Privy address on Base, PERMIT
 * off-ramp from that wallet to a PIX key. Never the custodial INTERNAL path.
 *
 * Quotes last 15 seconds. `subAccountId` is required on both the quote and
 * the ticket. The EIP-2612 spender is not in Avenia's public docs — see
 * `AVENIA_PERMIT_SPENDER`.
 */
import { createHash, randomUUID } from 'node:crypto';
import { z } from 'zod';

import { config } from '../../config/index.js';
import { useAveniaLiveHttp } from '../../lib/adapter-mode.js';
import { applyRate, formatMoney, zeroMoney, type Money } from '../../domain/money.js';
import { CHAIN_BASE, requireChain } from '../../lib/chains.js';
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
import {
  aveniaKycAttemptPath,
  aveniaTicketPath,
  getAveniaClient,
  type AveniaClient,
} from './avenia.client.js';
import {
  AVENIA_CHAIN,
  CRYPTO_DECIMALS,
  FIAT_CURRENCY,
  FIAT_DECIMALS,
  PROVIDER,
  QUOTE_TTL_MS,
  STUB_PERMIT_SPENDER,
  aveniaApprovedCapabilities,
  fromAveniaChain,
  mapAveniaKyc,
  mapAveniaTicketStatus,
  moneyFromAveniaDecimal,
  parseAveniaWebhook,
  parseExpiry,
  permitInstruction,
  pixInstruction,
  quoteDirection,
  rateFromQuoteAmounts,
  requireAveniaAsset,
  requireAveniaChain,
  requireAveniaFiat,
  settlementToken,
  stubRate,
  toAveniaDecimal,
  usdcPermitTypedData,
  verifyAveniaWebhook,
  webhookEventId,
} from './avenia-map.js';

const feeSchema = z
  .object({
    type: z.string().optional(),
    description: z.string().optional(),
    amount: z.union([z.string(), z.number()]),
    currency: z.string().optional(),
  })
  .passthrough();

const quoteSchema = z
  .object({
    quoteToken: z.string().min(1),
    inputCurrency: z.string(),
    inputPaymentMethod: z.string().optional(),
    inputAmount: z.union([z.string(), z.number()]),
    outputCurrency: z.string(),
    outputPaymentMethod: z.string().optional(),
    outputAmount: z.union([z.string(), z.number()]),
    basePrice: z.union([z.string(), z.number()]).optional(),
    pairName: z.string().optional(),
    appliedFees: z.array(feeSchema).optional(),
  })
  .passthrough();

const ticketCreateSchema = z
  .object({
    id: z.string().min(1),
    brCode: z.string().optional(),
    expiration: z.string().optional(),
  })
  .passthrough();

const ticketBodySchema = z
  .object({
    id: z.string().min(1),
    externalId: z.string().optional().nullable(),
    status: z.string(),
    reason: z.string().optional().nullable(),
    failureReason: z.string().optional().nullable(),
    createdAt: z.string().optional(),
    updatedAt: z.string().optional(),
    expiresAt: z.string().optional().nullable(),
    quote: z
      .object({
        inputCurrency: z.string().optional(),
        inputPaymentMethod: z.string().optional(),
        inputAmount: z.union([z.string(), z.number()]).optional(),
        outputCurrency: z.string().optional(),
        outputPaymentMethod: z.string().optional(),
        outputAmount: z.union([z.string(), z.number()]).optional(),
        outputBrCode: z.string().optional().nullable(),
      })
      .passthrough()
      .optional(),
    brazilianFiatSenderInfo: z.record(z.unknown()).optional(),
    brazilianFiatReceiverInfo: z.record(z.unknown()).optional(),
    blockchainReceiverInfo: z.record(z.unknown()).optional(),
    blockchainSenderInfo: z.record(z.unknown()).optional(),
    brlPixInputInfo: z.record(z.unknown()).optional(),
  })
  .passthrough();

const ticketGetSchema = z.union([
  ticketBodySchema,
  z.object({ ticket: ticketBodySchema }).passthrough(),
]);

const ticketListSchema = z
  .object({
    tickets: z.array(ticketBodySchema),
    cursor: z.string().optional().nullable(),
  })
  .passthrough();

const subaccountCreateSchema = z.object({
  id: z.string().min(1),
});

const webSdkSchema = z
  .object({
    attemptId: z.string().min(1),
    kycUrl: z.string().optional(),
  })
  .passthrough();

const importTokenSchema = z
  .object({
    id: z.string().min(1),
    message: z.string().optional(),
  })
  .passthrough();

const attemptSchema = z
  .object({
    id: z.string().min(1),
    userId: z.string().optional(),
    levelName: z.string().optional(),
    status: z.string(),
    result: z.string().optional().nullable(),
    resultMessage: z.string().optional().nullable(),
    rejectionLabels: z.array(z.string()).optional(),
    retryable: z.boolean().optional(),
    createdAt: z.string().optional(),
    updatedAt: z.string().optional(),
  })
  .passthrough();

const attemptGetSchema = z.union([
  z.object({ attempt: attemptSchema }).passthrough(),
  attemptSchema,
]);

const pixInfoSchema = z
  .object({
    name: z.string().optional(),
    taxId: z.string().optional(),
    bankName: z.string().optional(),
    ispb: z.string().optional(),
    amount: z.string().optional(),
  })
  .passthrough();

const blockedIspbSchema = z
  .object({
    ispbs: z.array(
      z
        .object({
          ispb: z.string(),
          bankName: z.string().optional(),
          blockedOperations: z.array(z.string()).optional(),
        })
        .passthrough(),
    ),
  })
  .passthrough();

export interface AveniaPermit {
  readonly r: string;
  readonly s: string;
  readonly v: number;
  readonly nonce: number;
  readonly deadline: number;
}

export interface AveniaPixDestination {
  readonly pixKey?: string;
  readonly pixMessage?: string;
  readonly userName?: string;
  readonly bankCode?: string;
  readonly branchCode?: string;
  readonly accountNumber?: string;
  readonly accountType?: string;
  readonly taxId?: string;
}

export interface AveniaMovementInput extends RampMovementInput {
  readonly permit?: AveniaPermit;
  readonly pixDestination?: AveniaPixDestination;
  readonly pixMessage?: string;
}

export interface AveniaPixInfo {
  readonly name: string | null;
  readonly taxId: string | null;
  readonly bankName: string | null;
  readonly ispb: string | null;
  readonly amount: string | null;
}

export interface AveniaBlockedIspb {
  readonly ispb: string;
  readonly bankName: string | null;
  readonly blockedOperations: readonly string[];
}

export interface AveniaPermitPreview {
  readonly tokenAddress: string;
  readonly spender: string | null;
  readonly amount: string;
  readonly deadline: number;
  readonly typedData: Record<string, unknown> | null;
}

interface QuoteTokenPayload {
  readonly quoteToken: string | null;
  readonly subAccountId: string | null;
  readonly method: string;
}

const stubQuotes = new Map<string, ProviderQuote>();
const stubMovements = new Map<string, RampMovement>();
const stubSubaccounts = new Map<string, string>();
const stubKyc = new Map<
  string,
  {
    attemptId: string;
    hostedUrl: string | null;
    status: string;
    result: string;
    retryable: boolean;
    rejection: string | null;
  }
>();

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
      ].join('|'),
    )
    .digest('hex')
    .slice(0, 24);
}

function unwrapTicket(raw: z.infer<typeof ticketGetSchema>): z.infer<typeof ticketBodySchema> {
  const record = raw as Record<string, unknown>;
  if (record.ticket && typeof record.ticket === 'object') {
    return record.ticket as z.infer<typeof ticketBodySchema>;
  }
  return raw as z.infer<typeof ticketBodySchema>;
}

function unwrapAttempt(raw: z.infer<typeof attemptGetSchema>): z.infer<typeof attemptSchema> {
  const record = raw as Record<string, unknown>;
  if (record.attempt && typeof record.attempt === 'object') {
    return record.attempt as z.infer<typeof attemptSchema>;
  }
  return raw as z.infer<typeof attemptSchema>;
}

function decodeQuoteToken(token: string | null): QuoteTokenPayload {
  if (!token) {
    return { quoteToken: null, subAccountId: null, method: 'pix' };
  }
  try {
    const parsed = JSON.parse(token) as QuoteTokenPayload;
    if (parsed && typeof parsed === 'object') {
      return {
        quoteToken: typeof parsed.quoteToken === 'string' ? parsed.quoteToken : token,
        subAccountId: typeof parsed.subAccountId === 'string' ? parsed.subAccountId : null,
        method: typeof parsed.method === 'string' ? parsed.method : 'pix',
      };
    }
  } catch {
    return { quoteToken: token, subAccountId: null, method: 'pix' };
  }
  return { quoteToken: token, subAccountId: null, method: 'pix' };
}

function encodeQuoteToken(input: QuoteTokenPayload): string {
  return JSON.stringify(input);
}

function requirePixDestination(dest: AveniaPixDestination | undefined): Record<string, unknown> {
  if (!dest) {
    throw new AdapterError(
      'Avenia off-ramp requires a PIX key or Brazilian bank account',
      PROVIDER,
      'pix_destination_required',
      422,
    );
  }
  if (dest.pixKey) {
    return {
      pixKey: dest.pixKey,
      ...(dest.pixMessage ? { pixMessage: dest.pixMessage } : {}),
    };
  }
  if (dest.userName && dest.bankCode && dest.branchCode && dest.accountNumber && dest.accountType && dest.taxId) {
    return {
      userName: dest.userName,
      bankCode: dest.bankCode,
      branchCode: dest.branchCode,
      accountNumber: dest.accountNumber,
      accountType: dest.accountType,
      taxId: dest.taxId,
    };
  }
  throw new AdapterError(
    'Provide either pix_key or the full Brazilian bank account fields',
    PROVIDER,
    'pix_destination_invalid',
    422,
  );
}

function requirePermit(permit: AveniaPermit | undefined): AveniaPermit {
  if (!permit) {
    throw new AdapterError(
      'Avenia off-ramp tickets require an EIP-2612 permit signed by the wallet',
      PROVIDER,
      'permit_required',
      422,
    );
  }
  if (!permit.r.startsWith('0x') || !permit.s.startsWith('0x')) {
    throw new AdapterError('Permit r and s must be 0x-prefixed hex', PROVIDER, 'permit_invalid', 422);
  }
  if (!Number.isInteger(permit.v) || !Number.isInteger(permit.nonce) || !Number.isInteger(permit.deadline)) {
    throw new AdapterError('Permit v, nonce and deadline must be integers', PROVIDER, 'permit_invalid', 422);
  }
  return permit;
}

export class AveniaAdapter implements RampProvider, KycProvider {
  readonly provider = PROVIDER;

  constructor(
    private readonly client: AveniaClient = getAveniaClient(),
    private readonly liveHttp = useAveniaLiveHttp(),
  ) {}

  async quote(input: RampQuoteInput): Promise<ProviderQuote> {
    requireAveniaChain(input.crypto.chain);
    const token = settlementToken(requireAveniaAsset(input.crypto.asset), input.crypto.chain);
    const fiatCurrency = requireAveniaFiat(input.fiatCurrency);
    const direction = quoteDirection(input.direction);
    const subAccountId = input.subject?.id;
    if (!subAccountId) {
      throw new AdapterError(
        'Avenia quotes require a subAccountId on both the quote and the ticket',
        PROVIDER,
        'subaccount_required',
        422,
      );
    }

    if (direction === 'onramp' && !input.fiatAmount) {
      throw new AdapterError('Avenia on-ramp quotes require a BRL amount', PROVIDER, 'fiat_amount_required', 422);
    }
    if (direction === 'offramp' && !input.cryptoAmount) {
      throw new AdapterError(
        'Avenia off-ramp quotes require the USDC amount the permit will pull',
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
        ref: { provider: PROVIDER, id: `avq_${quoteId(input)}` },
        direction: input.direction,
        fiatAmount,
        cryptoAmount,
        rate,
        fees: [],
        expiresAt: new Date(Date.now() + QUOTE_TTL_MS),
        providerToken: encodeQuoteToken({
          quoteToken: `stub-quote-${quoteId(input)}`,
          subAccountId,
          method: 'pix',
        }),
      };
      stubQuotes.set(quote.ref.id, quote);
      return quote;
    }

    const query: Record<string, string | undefined> = {
      inputCurrency: direction === 'onramp' ? fiatCurrency : token.symbol,
      inputPaymentMethod: direction === 'onramp' ? 'PIX' : AVENIA_CHAIN,
      outputCurrency: direction === 'onramp' ? token.symbol : fiatCurrency,
      outputPaymentMethod: direction === 'onramp' ? AVENIA_CHAIN : 'PIX',
      inputThirdParty: 'false',
      outputThirdParty: 'false',
      subAccountId,
      ...(direction === 'onramp'
        ? { inputAmount: toAveniaDecimal(input.fiatAmount!) }
        : { inputAmount: toAveniaDecimal(input.cryptoAmount!) }),
      ...(direction === 'offramp' ? { blockchainSendMethod: 'PERMIT' } : {}),
    };

    const raw = await this.client.request({
      method: 'GET',
      path: '/v2/account/quote/fixed-rate',
      query,
      schema: quoteSchema,
    });

    const fiat = moneyFromAveniaDecimal(
      direction === 'onramp' ? raw.inputAmount : raw.outputAmount,
      FIAT_DECIMALS,
      fiatCurrency,
    );
    const crypto = moneyFromAveniaDecimal(
      direction === 'onramp' ? raw.outputAmount : raw.inputAmount,
      token.decimals,
      token.symbol,
    );
    if (!fiat || !crypto) {
      throw new AdapterError('Avenia quote omitted an amount', PROVIDER, 'schema_mismatch', 502);
    }

    const fees = (raw.appliedFees ?? []).flatMap((fee) => {
      const amount = moneyFromAveniaDecimal(fee.amount, FIAT_DECIMALS, fee.currency ?? fiatCurrency);
      if (!amount) {
        return [];
      }
      return [{ label: fee.type ?? fee.description ?? 'fee', amount }];
    });

    return {
      ref: { provider: PROVIDER, id: raw.quoteToken.slice(0, 48) },
      direction: input.direction,
      fiatAmount: fiat,
      cryptoAmount: crypto,
      rate: rateFromQuoteAmounts(
        direction === 'onramp' ? fiat : crypto,
        direction === 'onramp' ? crypto : fiat,
      ),
      fees,
      expiresAt: new Date(Date.now() + QUOTE_TTL_MS),
      providerToken: encodeQuoteToken({
        quoteToken: raw.quoteToken,
        subAccountId,
        method: 'pix',
      }),
    };
  }

  async createMovement(input: AveniaMovementInput): Promise<RampMovement> {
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
        throw new AdapterError('Avenia ticket was not found', PROVIDER, 'not_found', 404);
      }
      return existing;
    }
    const raw = await this.client.request({
      method: 'GET',
      path: aveniaTicketPath(ref.id),
      query: {},
      schema: ticketGetSchema,
    });
    return this.mapTicket(unwrapTicket(raw));
  }

  async getMovementByExternalReference(
    externalReference: string,
    subAccountId?: string,
  ): Promise<RampMovement | null> {
    if (!this.liveHttp) {
      return [...stubMovements.values()].find((movement) => movement.externalReference === externalReference) ?? null;
    }
    const raw = await this.client.request({
      method: 'GET',
      path: '/v2/account/tickets/',
      query: {
        externalId: externalReference,
        ...(subAccountId ? { subAccountId } : {}),
      },
      schema: ticketListSchema,
    });
    const ticket = raw.tickets[0];
    return ticket ? this.mapTicket(ticket) : null;
  }

  async cancelMovement(ref: ProviderRef): Promise<RampMovement> {
    if (!this.liveHttp) {
      const existing = stubMovements.get(ref.id);
      if (!existing) {
        throw new AdapterError('Avenia ticket was not found', PROVIDER, 'not_found', 404);
      }
      const cancelled: RampMovement = {
        ...existing,
        status: MovementStatus.Cancelled,
        providerStatus: 'CANCELED',
      };
      stubMovements.set(ref.id, cancelled);
      return cancelled;
    }
    await this.client.request({
      method: 'PATCH',
      path: `${aveniaTicketPath(ref.id)}/cancel`,
      query: {},
      schema: z.object({}).passthrough(),
    });
    return this.getMovement(ref);
  }

  async verifyWebhook(input: WebhookRequest): Promise<WebhookVerification> {
    if (!this.liveHttp) {
      return verifyAveniaWebhook(input, undefined);
    }
    try {
      const pem = await this.client.publicKeyPem();
      const first = verifyAveniaWebhook(input, pem);
      if (first.verified) {
        return first;
      }
      this.client.clearPublicKey();
      const refreshed = await this.client.publicKeyPem();
      return verifyAveniaWebhook(input, refreshed);
    } catch {
      return { verified: false, reason: 'public_key_fetch_failed' };
    }
  }

  parseWebhook(input: WebhookRequest): ProviderEvent {
    let payload: unknown = input.rawBody;
    try {
      payload = JSON.parse(input.rawBody) as unknown;
    } catch {
      payload = null;
    }
    return parseAveniaWebhook(payload);
  }

  webhookEventId(payload: unknown): string | null {
    return webhookEventId(payload);
  }

  async startVerification(input: StartVerificationInput): Promise<VerificationSession> {
    const subAccountId = input.subjectId;
    if (!this.liveHttp) {
      const existing = stubKyc.get(subAccountId);
      const attemptId = existing?.attemptId ?? `avkyc_${randomUUID()}`;
      stubKyc.set(subAccountId, {
        attemptId,
        hostedUrl: `https://kyc.stub.avenia.io/verify?sub=${encodeURIComponent(subAccountId)}`,
        status: 'PENDING',
        result: '',
        retryable: true,
        rejection: null,
      });
      return {
        subject: { provider: PROVIDER, id: subAccountId },
        status: VerificationStatus.Pending,
        hostedUrl: stubKyc.get(subAccountId)!.hostedUrl,
        expiresAt: null,
      };
    }
    const raw = await this.client.request({
      method: 'POST',
      path: '/v2/kyc/new-level-1/web-sdk',
      query: { subAccountId },
      body: {
        ...(input.redirectUrl ? { redirectUrl: input.redirectUrl } : {}),
      },
      schema: webSdkSchema,
    });
    stubKyc.set(subAccountId, {
      attemptId: raw.attemptId,
      hostedUrl: raw.kycUrl ?? null,
      status: 'PENDING',
      result: '',
      retryable: true,
      rejection: null,
    });
    return {
      subject: { provider: PROVIDER, id: subAccountId },
      status: VerificationStatus.Pending,
      hostedUrl: raw.kycUrl ?? null,
      expiresAt: null,
    };
  }

  async getVerification(subject: ProviderRef): Promise<VerificationSnapshot> {
    const cached = stubKyc.get(subject.id);
    if (!this.liveHttp) {
      if (!cached) {
        return emptySnapshot(subject.id);
      }
      const mapped = mapAveniaKyc({ status: cached.status, result: cached.result });
      return {
        subject: { provider: PROVIDER, id: subject.id },
        subjectType: VerificationSubjectType.Individual,
        status: mapped.status,
        capabilities: mapped.status === VerificationStatus.Approved ? aveniaApprovedCapabilities() : [],
        outstandingRequirements:
          mapped.status === VerificationStatus.Approved ? [] : ['Complete Avenia Level 1 KYC'],
        rejectionReason: cached.rejection,
        retryable: cached.retryable,
        expiresAt: null,
        providerStatus: cached.result ? `${cached.status}:${cached.result}` : cached.status,
      };
    }

    const attemptId = cached?.attemptId;
    if (!attemptId) {
      return emptySnapshot(subject.id);
    }
    const raw = await this.client.request({
      method: 'GET',
      path: aveniaKycAttemptPath(attemptId),
      query: { subAccountId: subject.id },
      schema: attemptGetSchema,
    });
    const attempt = unwrapAttempt(raw);
    const mapped = mapAveniaKyc({ status: attempt.status, result: attempt.result });
    return {
      subject: { provider: PROVIDER, id: subject.id },
      subjectType: VerificationSubjectType.Individual,
      status: mapped.status,
      capabilities: mapped.status === VerificationStatus.Approved ? aveniaApprovedCapabilities() : [],
      outstandingRequirements:
        mapped.status === VerificationStatus.Approved ? [] : ['Complete Avenia Level 1 KYC'],
      rejectionReason: attempt.resultMessage ?? null,
      retryable: attempt.retryable ?? mapped.status === VerificationStatus.Rejected,
      expiresAt: null,
      providerStatus: attempt.result ? `${attempt.status}:${attempt.result}` : attempt.status,
    };
  }

  async importVerification(input: {
    readonly subject: ProviderRef;
    readonly token: string;
  }): Promise<VerificationSnapshot> {
    if (!this.liveHttp) {
      stubKyc.set(input.subject.id, {
        attemptId: `avkyc_import_${randomUUID()}`,
        hostedUrl: null,
        status: 'PROCESSING',
        result: '',
        retryable: true,
        rejection: null,
      });
      return this.getVerification(input.subject);
    }
    const raw = await this.client.request({
      method: 'POST',
      path: '/v2/kyc/import-token/',
      query: { subAccountId: input.subject.id },
      body: { importToken: input.token },
      schema: importTokenSchema,
    });
    stubKyc.set(input.subject.id, {
      attemptId: raw.id,
      hostedUrl: null,
      status: 'PROCESSING',
      result: '',
      retryable: true,
      rejection: null,
    });
    return this.getVerification(input.subject);
  }

  async createSubaccount(name: string): Promise<string> {
    const trimmed = name.trim().slice(0, 64);
    if (!trimmed) {
      throw new AdapterError('Avenia subaccount name is required', PROVIDER, 'subaccount_name_required', 422);
    }
    if (!this.liveHttp) {
      const existing = stubSubaccounts.get(trimmed);
      if (existing) {
        return existing;
      }
      const id = `sub_${createHash('sha256').update(trimmed).digest('hex').slice(0, 32)}`;
      stubSubaccounts.set(trimmed, id);
      return id;
    }
    const raw = await this.client.request({
      method: 'POST',
      path: '/v2/account/sub-accounts',
      body: { accountType: 'INDIVIDUAL', name: trimmed },
      schema: subaccountCreateSchema,
    });
    return raw.id;
  }

  async lookupPix(pixKey: string, decode = true): Promise<AveniaPixInfo> {
    if (!this.liveHttp) {
      return {
        name: 'Ada Lovelace',
        taxId: '***.317.608-**',
        bankName: 'Example Bank',
        ispb: '00000000',
        amount: null,
      };
    }
    const raw = await this.client.request({
      method: 'GET',
      path: '/v2/account/bank-accounts/brl/pix-info',
      query: { pixKey, decodePixKey: decode ? 'true' : 'false' },
      schema: pixInfoSchema,
    });
    return {
      name: raw.name ?? null,
      taxId: raw.taxId ?? null,
      bankName: raw.bankName ?? null,
      ispb: raw.ispb ?? null,
      amount: raw.amount || null,
    };
  }

  async listBlockedIspbs(subAccountId?: string): Promise<readonly AveniaBlockedIspb[]> {
    if (!this.liveHttp) {
      return [];
    }
    const raw = await this.client.request({
      method: 'GET',
      path: '/v2/account/bank-accounts/brl/blacklisted-ispbs',
      query: subAccountId ? { subAccountId } : {},
      schema: blockedIspbSchema,
    });
    return raw.ispbs.map((row) => ({
      ispb: row.ispb,
      bankName: row.bankName ?? null,
      blockedOperations: row.blockedOperations ?? [],
    }));
  }

  permitPreview(input: {
    owner: string;
    amount: Money;
    nonce?: number;
    deadline?: number;
  }): AveniaPermitPreview {
    const token = settlementToken('USDC', CHAIN_BASE);
    const spender = this.liveHttp ? config.AVENIA_PERMIT_SPENDER ?? null : STUB_PERMIT_SPENDER;
    const deadline = input.deadline ?? Math.floor(Date.now() / 1000) + 600;
    const nonce = input.nonce ?? 0;
    const domainName = this.liveHttp ? config.AVENIA_PERMIT_DOMAIN_NAME : 'USD Coin';
    const domainVersion = this.liveHttp ? config.AVENIA_PERMIT_DOMAIN_VERSION : '2';
    return {
      tokenAddress: token.address,
      spender,
      amount: formatMoney(input.amount),
      deadline,
      typedData:
        spender && domainName && domainVersion
          ? usdcPermitTypedData({
              owner: input.owner,
              spender,
              value: input.amount.base,
              nonce,
              deadline,
              tokenAddress: token.address,
              chainId: requireChain(CHAIN_BASE).evmChainId,
              name: domainName,
              version: domainVersion,
            })
          : null,
    };
  }

  applyStubFill(
    ticketId: string,
    status: 'PAID' | 'FAILED' | 'UNPAID' | 'PROCESSING' | 'ON-HOLD' | 'CANCELED' | 'PARTIAL-FAILED',
    txHash?: string,
  ): void {
    const existing = stubMovements.get(ticketId);
    if (!existing) {
      return;
    }
    const mapped = mapAveniaTicketStatus(status);
    stubMovements.set(ticketId, {
      ...existing,
      status: mapped.status,
      providerStatus: status,
      txHash: txHash ?? existing.txHash,
      failureReason: status === 'FAILED' ? existing.failureReason ?? 'provider_rejected' : null,
      settledAmount: status === 'PAID' ? existing.cryptoAmount : existing.settledAmount,
    });
  }

  applyStubKyc(
    subAccountId: string,
    status: 'PENDING' | 'PROCESSING' | 'COMPLETED' | 'EXPIRED',
    result: 'APPROVED' | 'REJECTED' | '' = '',
  ): void {
    const current = stubKyc.get(subAccountId) ?? {
      attemptId: `avkyc_${subAccountId}`,
      hostedUrl: null,
      status,
      result,
      retryable: true,
      rejection: null,
    };
    stubKyc.set(subAccountId, {
      ...current,
      status,
      result,
      rejection: result === 'REJECTED' ? 'name does not match' : null,
    });
  }

  rememberKycAttempt(subAccountId: string, attemptId: string): void {
    const current = stubKyc.get(subAccountId);
    stubKyc.set(subAccountId, {
      attemptId,
      hostedUrl: current?.hostedUrl ?? null,
      status: current?.status ?? 'PENDING',
      result: current?.result ?? '',
      retryable: current?.retryable ?? true,
      rejection: current?.rejection ?? null,
    });
  }

  private async createOnramp(input: AveniaMovementInput): Promise<RampMovement> {
    if (!input.destinationAddress) {
      throw new AdapterError('On-ramp requires the Privy wallet address', PROVIDER, 'destination_required', 422);
    }
    const meta = decodeQuoteToken(input.quote.providerToken);
    const expiresAt = new Date(Date.now() + 10 * 60_000);

    if (!this.liveHttp) {
      const brCode =
        '00020126810014br.gov.bcb.pix01365c2c61a1-134b-4c34-958f-ea3122ac717f0219Avenia Ticket Payment5204000053039865406100.005802BR5917Avenia API Ltda6009Sao Paulo6304DE64';
      return this.stubCreate(
        input,
        pixInstruction({
          amount: input.quote.fiatAmount,
          brCode,
          expiresAt,
        }),
        expiresAt,
      );
    }

    if (!meta.quoteToken || !meta.subAccountId) {
      throw new AdapterError('Avenia quote token is missing; request a fresh 15s quote', PROVIDER, 'quote_missing', 409);
    }

    const raw = await this.client.request({
      method: 'POST',
      path: '/v2/account/tickets/',
      query: { subAccountId: meta.subAccountId },
      body: {
        quoteToken: meta.quoteToken,
        externalId: input.externalReference,
        ticketBrlPixInput: {
          additionalData: input.pixMessage ?? 'Echo PIX on-ramp',
        },
        ticketBlockchainOutput: {
          walletChain: AVENIA_CHAIN,
          walletAddress: input.destinationAddress,
        },
      },
      schema: ticketCreateSchema,
    });

    return {
      ref: { provider: PROVIDER, id: raw.id },
      externalReference: input.externalReference,
      direction: input.direction,
      status: MovementStatus.Pending,
      fiatAmount: input.quote.fiatAmount,
      cryptoAmount: input.quote.cryptoAmount,
      settledAmount: null,
      instruction: raw.brCode
        ? pixInstruction({
            amount: input.quote.fiatAmount,
            brCode: raw.brCode,
            expiresAt: parseExpiry(raw.expiration) ?? expiresAt,
          })
        : null,
      txHash: null,
      refundTxHash: null,
      failureReason: null,
      expiresAt: parseExpiry(raw.expiration) ?? expiresAt,
      providerStatus: 'UNPAID',
    };
  }

  private async createOfframp(input: AveniaMovementInput): Promise<RampMovement> {
    const wallet = input.destinationAddress ?? input.refundAddress;
    if (!wallet) {
      throw new AdapterError('Off-ramp requires the Privy wallet that will sign the permit', PROVIDER, 'wallet_required', 422);
    }
    const meta = decodeQuoteToken(input.quote.providerToken);
    const preview = this.permitPreview({
      owner: wallet,
      amount: input.quote.cryptoAmount,
      nonce: input.permit?.nonce,
      deadline: input.permit?.deadline,
    });
    const expiresAt = new Date((preview.deadline || Math.floor(Date.now() / 1000) + 600) * 1000);

    if (!this.liveHttp) {
      if (!input.permit) {
        return this.stubCreate(
          input,
          permitInstruction({
            tokenAddress: preview.tokenAddress,
            spender: preview.spender ?? STUB_PERMIT_SPENDER,
            amount: input.quote.cryptoAmount,
            deadline: expiresAt,
            typedData: preview.typedData ?? {},
            expiresAt,
          }),
          expiresAt,
        );
      }
      return this.stubCreate(input, null, expiresAt, MovementStatus.Submitted, 'PROCESSING');
    }

    if (!meta.quoteToken || !meta.subAccountId) {
      throw new AdapterError('Avenia quote token is missing; request a fresh 15s quote', PROVIDER, 'quote_missing', 409);
    }
    const permit = requirePermit(input.permit);
    const pixOut = requirePixDestination(input.pixDestination);

    const raw = await this.client.request({
      method: 'POST',
      path: '/v2/account/tickets/',
      query: { subAccountId: meta.subAccountId },
      body: {
        quoteToken: meta.quoteToken,
        externalId: input.externalReference,
        ticketBlockchainInput: {
          walletAddress: wallet,
          permit: {
            r: permit.r,
            s: permit.s,
            v: permit.v,
            nonce: permit.nonce,
            deadline: permit.deadline,
          },
        },
        ticketBrlPixOutput: pixOut,
      },
      schema: ticketCreateSchema,
    });

    return {
      ref: { provider: PROVIDER, id: raw.id },
      externalReference: input.externalReference,
      direction: input.direction,
      status: MovementStatus.Submitted,
      fiatAmount: input.quote.fiatAmount,
      cryptoAmount: input.quote.cryptoAmount,
      settledAmount: null,
      instruction: null,
      txHash: null,
      refundTxHash: null,
      failureReason: null,
      expiresAt,
      providerStatus: 'PROCESSING',
    };
  }

  private stubCreate(
    input: AveniaMovementInput,
    instruction: PaymentInstruction | null,
    expiresAt: Date | null,
    status: MovementStatus = MovementStatus.Pending,
    providerStatus = 'UNPAID',
  ): RampMovement {
    const id = `avt_${createHash('sha256').update(input.externalReference).digest('hex').slice(0, 24)}`;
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
    return movement;
  }

  private mapTicket(raw: z.infer<typeof ticketBodySchema>): RampMovement {
    const mapped = mapAveniaTicketStatus(raw.status);
    const quote = raw.quote ?? {};
    const inputCurrency = (quote.inputCurrency ?? '').toUpperCase();
    const outputCurrency = (quote.outputCurrency ?? '').toUpperCase();
    const onramp = inputCurrency === FIAT_CURRENCY || outputCurrency === 'USDC';
    const fiat = moneyFromAveniaDecimal(
      onramp ? quote.inputAmount : quote.outputAmount,
      FIAT_DECIMALS,
      FIAT_CURRENCY,
    ) ?? zeroMoney(FIAT_DECIMALS, FIAT_CURRENCY);
    const crypto = moneyFromAveniaDecimal(
      onramp ? quote.outputAmount : quote.inputAmount,
      CRYPTO_DECIMALS,
      'USDC',
    ) ?? zeroMoney(CRYPTO_DECIMALS, 'USDC');
    const pixInfo = asRecord(raw.brlPixInputInfo);
    const sender = asRecord(raw.brazilianFiatSenderInfo);
    const brCode =
      stringField(pixInfo?.brCode, quote.outputBrCode, sender?.brCode) ?? null;
    const receiver = asRecord(raw.blockchainReceiverInfo);
    const senderChain = asRecord(raw.blockchainSenderInfo);
    const txHash = stringField(receiver?.txHash, senderChain?.txHash);
    if (receiver?.walletChain) {
      fromAveniaChain(String(receiver.walletChain));
    }

    return {
      ref: { provider: PROVIDER, id: raw.id },
      externalReference: raw.externalId ?? null,
      direction: onramp ? MovementDirection.FiatToCrypto : MovementDirection.CryptoToFiat,
      status: mapped.status,
      fiatAmount: fiat,
      cryptoAmount: crypto,
      settledAmount: mapped.status === MovementStatus.Confirmed ? crypto : null,
      instruction:
        brCode && mapped.status === MovementStatus.Pending
          ? pixInstruction({
              amount: fiat,
              brCode,
              expiresAt: parseExpiry(raw.expiresAt),
            })
          : null,
      txHash,
      refundTxHash: null,
      failureReason: raw.failureReason || raw.reason || null,
      expiresAt: parseExpiry(raw.expiresAt),
      providerStatus: raw.status,
    };
  }

}

function emptySnapshot(subjectId: string): VerificationSnapshot {
  return {
    subject: { provider: PROVIDER, id: subjectId },
    subjectType: VerificationSubjectType.Individual,
    status: VerificationStatus.NotStarted,
    capabilities: [],
    outstandingRequirements: ['Start Avenia Level 1 KYC'],
    rejectionReason: null,
    retryable: true,
    expiresAt: null,
    providerStatus: 'NOT_STARTED',
  };
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object' ? (value as Record<string, unknown>) : null;
}

function stringField(...values: unknown[]): string | null {
  for (const value of values) {
    if (typeof value === 'string' && value.length > 0) {
      return value;
    }
  }
  return null;
}

let instance: AveniaAdapter | null = null;

export function getAveniaAdapter(): AveniaAdapter {
  if (!instance) {
    instance = new AveniaAdapter();
  }
  return instance;
}

export function resetAveniaAdapter(): void {
  instance = null;
  stubQuotes.clear();
  stubMovements.clear();
  stubSubaccounts.clear();
  stubKyc.clear();
}

export function stubSettleAvenia(
  ticketId: string,
  status: 'PAID' | 'FAILED' | 'UNPAID' | 'PROCESSING' | 'ON-HOLD' | 'CANCELED' | 'PARTIAL-FAILED',
  txHash?: string,
): void {
  getAveniaAdapter().applyStubFill(ticketId, status, txHash);
}

export function stubApproveAveniaKyc(subAccountId: string): void {
  getAveniaAdapter().applyStubKyc(subAccountId, 'COMPLETED', 'APPROVED');
}
