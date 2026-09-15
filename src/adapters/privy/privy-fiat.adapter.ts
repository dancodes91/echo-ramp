/**
 * Privy/Bridge fiat deposit accounts and payouts.
 *
 * Standing bank details (VBANs) and payout destinations are provider resources.
 * Rheza stores references and a display mask, never treating Privy ids as its
 * own primary keys. Payouts on a user-owned wallet require the user's JWT.
 */
import { createHash } from 'node:crypto';
import { z } from 'zod';

import { config } from '../../config/index.js';
import { isStubMode } from '../../lib/adapter-mode.js';
import { CHAIN_BASE, primaryChain } from '../../lib/chains.js';
import { requireToken } from '../../lib/tokens.js';
import type { BankAccountRail } from '../contracts/bank-account.provider.js';
import type { UserAuthorization } from '../contracts/common.js';
import { AdapterError } from '../adapter.types.js';
import { getPrivyClient, withUserAuthorization, type PrivyClient } from './privy.client.js';
import {
  cryptoMoneyFromPrivy,
  defaultRailForCurrency,
  fiatMoneyFromPrivy,
  fromPrivyAsset,
  fromPrivyChain,
  lastFour,
  mapPrivyAccountType,
  mapPrivyPaymentRail,
  maskIdentifier,
  normaliseFiatCurrency,
  onChainStepConfirmed,
  payoutRetryable,
  PRIVY_FIAT_PROVIDER,
  toPrivyAccountType,
  toPrivyAmount,
  toPrivyAsset,
  toPrivyChain,
  toPrivyCurrency,
} from './privy-fiat-map.js';
import type { Money } from '../../domain/money.js';
import { zeroMoney } from '../../domain/money.js';

const PROVIDER = 'privy' as const;

function bridgeEnvironment(): 'sandbox' | 'production' {
  if (config.PRIVY_BRIDGE_ENVIRONMENT) {
    return config.PRIVY_BRIDGE_ENVIRONMENT;
  }
  return config.ADAPTER_MODE === 'live' ? 'production' : 'sandbox';
}

const depositInstructionsSchema = z
  .object({
    bank_name: z.string().optional(),
    bank_address: z.string().optional(),
    bank_routing_number: z.string().optional(),
    bank_account_number: z.string().optional(),
    bank_beneficiary_name: z.string().optional(),
    iban: z.string().optional(),
    bic: z.string().optional(),
    payment_rails: z.array(z.string()).optional(),
  })
  .passthrough()
  .nullable();

const fiatDepositAccountSchema = z.object({
  id: z.string().min(1),
  wallet_id: z.string().min(1),
  provider: z.literal('bridge').or(z.string()),
  environment: z.enum(['production', 'sandbox']).optional(),
  status: z.enum(['activated', 'deactivated']).or(z.string()),
  source: z
    .object({
      currency: z.string().min(1),
      payment_rails: z.array(z.string()).optional(),
    })
    .passthrough(),
  destination: z
    .object({
      asset: z.string().min(1),
      chain: z.string().min(1),
    })
    .passthrough(),
  deposit_instructions: depositInstructionsSchema.optional(),
  created_at: z.union([z.string(), z.number()]).optional(),
});

const createDepositResponseSchema = z.object({
  fiat_deposit_account: fiatDepositAccountSchema,
});

const listDepositResponseSchema = z.object({
  deposit_accounts: z.array(fiatDepositAccountSchema).optional(),
  fiat_deposit_accounts: z.array(fiatDepositAccountSchema).optional(),
});

const getDepositResponseSchema = z.union([
  createDepositResponseSchema,
  fiatDepositAccountSchema,
]);

const externalAccountSchema = z.object({
  id: z.string().min(1),
  user_id: z.string().optional(),
  organization_id: z.string().optional(),
  provider: z.string().optional(),
  environment: z.enum(['production', 'sandbox']).optional(),
  currency: z.string().min(1),
  account_type: z.string().min(1),
  bank_name: z.string().optional(),
  last_4: z.string().optional(),
  account_owner_name: z.string().optional(),
  created_at: z.union([z.string(), z.number()]).optional(),
});

const createExternalResponseSchema = z.object({
  external_fiat_account: externalAccountSchema,
});

const listExternalResponseSchema = z.object({
  accounts: z.array(externalAccountSchema).optional(),
});

const getExternalResponseSchema = z.union([
  createExternalResponseSchema,
  externalAccountSchema,
]);

const actionStepSchema = z
  .object({
    type: z.string().optional(),
    status: z.string().optional(),
    failure_reason: z.string().optional(),
  })
  .passthrough();

const walletActionSchema = z
  .object({
    id: z.string().min(1),
    wallet_id: z.string().optional(),
    type: z.string().optional(),
    status: z.string().min(1),
    provider: z.string().optional(),
    environment: z.string().optional(),
    source: z
      .object({
        asset: z.string().optional(),
        chain: z.string().optional(),
        amount: z.string().optional(),
      })
      .optional(),
    destination: z
      .object({
        fiat_account_id: z.string().optional(),
      })
      .optional(),
    failure_reason: z.string().nullable().optional(),
    steps: z.array(actionStepSchema).optional(),
    created_at: z.union([z.string(), z.number()]).optional(),
  })
  .passthrough();

export interface DepositInstructions {
  readonly bankName: string | null;
  readonly bankAddress: string | null;
  readonly accountName: string | null;
  readonly accountNumber: string | null;
  readonly routingNumber: string | null;
  readonly iban: string | null;
  readonly bic: string | null;
  readonly paymentRails: readonly string[];
}

export interface ProviderDepositAccount {
  readonly ref: { readonly provider: typeof PROVIDER; readonly id: string };
  readonly walletId: string;
  readonly currency: string;
  readonly rail: BankAccountRail;
  readonly paymentRails: readonly string[];
  readonly destinationAsset: string;
  readonly destinationChain: string;
  readonly status: 'activated' | 'deactivated';
  readonly environment: 'sandbox' | 'production';
  readonly instructions: DepositInstructions | null;
  readonly displaySummary: {
    readonly bankName: string | null;
    readonly holderName: string | null;
    readonly last4: string | null;
    readonly rail: BankAccountRail;
  };
}

export interface ProviderPayoutAccount {
  readonly ref: { readonly provider: typeof PROVIDER; readonly id: string };
  readonly subjectId: string;
  readonly currency: string;
  readonly rail: BankAccountRail;
  readonly holderName: string | null;
  readonly bankName: string | null;
  readonly last4: string | null;
  readonly maskedIdentifier: string;
}

export interface ProviderWalletAction {
  readonly id: string;
  readonly walletId: string | null;
  readonly status: string;
  readonly sourceAmount: Money | null;
  readonly sourceAsset: string | null;
  readonly sourceChain: string | null;
  readonly fiatAccountId: string | null;
  readonly failureReason: string | null;
  readonly onChainConfirmed: boolean;
  readonly retryable: boolean;
  readonly steps: readonly Record<string, unknown>[];
}

export interface CreateDepositAccountInput {
  readonly walletId: string;
  readonly currency: string;
  readonly destinationAsset: string;
  readonly destinationChain: string;
  readonly idempotencyKey: string;
}

export interface RegisterExternalAccountInput {
  readonly subjectId: string;
  readonly subjectKind: 'user' | 'organization';
  readonly rail: BankAccountRail;
  readonly currency: string;
  readonly countryCode: string;
  readonly accountHolderName: string;
  readonly bankName?: string;
  readonly details: Readonly<Record<string, string>>;
  readonly address?: Readonly<Record<string, string>>;
  readonly idempotencyKey: string;
}

export interface CreatePayoutInput {
  readonly walletId: string;
  readonly fiatAccountId: string;
  readonly amount: Money;
  readonly chain: string;
  readonly authorization: UserAuthorization;
  readonly idempotencyKey: string;
}

export type PrivyFiatWebhookEvent =
  | {
      readonly kind: 'deposit';
      readonly stage: 'started' | 'completed' | 'failed';
      readonly providerDepositId: string | null;
      readonly depositAccountId: string;
      readonly walletId: string;
      readonly sourceAmount: Money | null;
      readonly destinationAmount: Money | null;
      readonly chain: string | null;
      readonly txHash: string | null;
      readonly paymentRail: string | null;
      readonly senderName: string | null;
      readonly failureReason: string | null;
      readonly retryable: false;
    }
  | {
      readonly kind: 'payout';
      readonly stage: 'created' | 'succeeded' | 'rejected' | 'failed';
      readonly actionId: string;
      readonly walletId: string | null;
      readonly sourceAmount: Money | null;
      readonly chain: string | null;
      readonly fiatAccountId: string | null;
      readonly failureReason: string | null;
      readonly onChainConfirmed: boolean;
      readonly retryable: boolean;
    };

interface StubDeposit {
  account: ProviderDepositAccount;
}

interface StubExternal {
  account: ProviderPayoutAccount;
}

interface StubAction {
  action: ProviderWalletAction;
}

const stubDeposits = new Map<string, StubDeposit>();
const stubExternals = new Map<string, StubExternal>();
const stubActions = new Map<string, StubAction>();

function encodePath(id: string): string {
  return encodeURIComponent(id);
}

function mapInstructions(
  raw: z.infer<typeof depositInstructionsSchema> | undefined,
): DepositInstructions | null {
  if (!raw) {
    return null;
  }
  return {
    bankName: raw.bank_name ?? null,
    bankAddress: raw.bank_address ?? null,
    accountName: raw.bank_beneficiary_name ?? null,
    accountNumber: raw.bank_account_number ?? null,
    routingNumber: raw.bank_routing_number ?? null,
    iban: raw.iban ?? null,
    bic: raw.bic ?? null,
    paymentRails: raw.payment_rails ?? [],
  };
}

function mapDepositAccount(raw: z.infer<typeof fiatDepositAccountSchema>): ProviderDepositAccount {
  const currency = normaliseFiatCurrency(raw.source.currency);
  const rails = raw.source.payment_rails ?? raw.deposit_instructions?.payment_rails ?? [];
  const rail = rails[0] ? mapPrivyPaymentRail(rails[0]) : defaultRailForCurrency(currency);
  const instructions = mapInstructions(raw.deposit_instructions);
  const last4 = lastFour(instructions?.accountNumber ?? instructions?.iban ?? null);
  const chain = fromPrivyChain(raw.destination.chain) ?? raw.destination.chain;
  return {
    ref: { provider: PROVIDER, id: raw.id },
    walletId: raw.wallet_id,
    currency,
    rail,
    paymentRails: rails,
    destinationAsset: fromPrivyAsset(raw.destination.asset),
    destinationChain: chain,
    status: raw.status === 'deactivated' ? 'deactivated' : 'activated',
    environment: raw.environment === 'production' ? 'production' : 'sandbox',
    instructions,
    displaySummary: {
      bankName: instructions?.bankName ?? null,
      holderName: instructions?.accountName ?? null,
      last4,
      rail,
    },
  };
}

function mapExternalAccount(raw: z.infer<typeof externalAccountSchema>): ProviderPayoutAccount {
  const last4 = raw.last_4 ?? null;
  return {
    ref: { provider: PROVIDER, id: raw.id },
    subjectId: raw.user_id ?? raw.organization_id ?? '',
    currency: normaliseFiatCurrency(raw.currency),
    rail: mapPrivyAccountType(raw.account_type),
    holderName: raw.account_owner_name ?? null,
    bankName: raw.bank_name ?? null,
    last4,
    maskedIdentifier: maskIdentifier(last4),
  };
}

function mapWalletAction(raw: z.infer<typeof walletActionSchema>): ProviderWalletAction {
  const chain = raw.source?.chain ? fromPrivyChain(raw.source.chain) : null;
  const asset = raw.source?.asset ? fromPrivyAsset(raw.source.asset) : null;
  let sourceAmount: Money | null = null;
  if (raw.source?.amount && asset && chain) {
    sourceAmount = cryptoMoneyFromPrivy(raw.source.amount, asset, chain);
  }
  const onChainConfirmed = onChainStepConfirmed(raw.steps);
  return {
    id: raw.id,
    walletId: raw.wallet_id ?? null,
    status: raw.status,
    sourceAmount,
    sourceAsset: asset,
    sourceChain: chain,
    fiatAccountId: raw.destination?.fiat_account_id ?? null,
    failureReason: raw.failure_reason ?? null,
    onChainConfirmed,
    retryable: payoutRetryable({ status: raw.status, onChainConfirmed }),
    steps: raw.steps ?? [],
  };
}

function stubDepositId(walletId: string, currency: string): string {
  return `da_stub_${walletId}_${normaliseFiatCurrency(currency).toLowerCase()}`;
}

function stubInstructions(currency: string): DepositInstructions {
  const code = normaliseFiatCurrency(currency);
  if (code === 'EUR') {
    return {
      bankName: 'Stub SEPA Bank',
      bankAddress: '1 Bankplatz, Frankfurt',
      accountName: 'Echo User',
      accountNumber: null,
      routingNumber: null,
      iban: 'DE89370400440532013000',
      bic: 'COBADEFFXXX',
      paymentRails: ['sepa'],
    };
  }
  if (code === 'GBP') {
    return {
      bankName: 'Stub Faster Payments Bank',
      bankAddress: '1 Threadneedle St, London',
      accountName: 'Echo User',
      accountNumber: '12345678',
      routingNumber: '040004',
      iban: null,
      bic: null,
      paymentRails: ['faster_payments'],
    };
  }
  return {
    bankName: 'Lead Bank',
    bankAddress: '1801 Main St., Kansas City, MO 64108',
    accountName: 'Echo User',
    accountNumber: '1234567890',
    routingNumber: '101019644',
    iban: null,
    bic: null,
    paymentRails: ['ach_push', 'wire'],
  };
}

function buildAccountObject(input: RegisterExternalAccountInput): Record<string, unknown> {
  const type = toPrivyAccountType(input.rail);
  const details = input.details;
  if (type === 'us') {
    return {
      type,
      account_number: details.account_number,
      routing_number: details.routing_number,
      ...(details.checking_or_savings ? { checking_or_savings: details.checking_or_savings } : {}),
    };
  }
  if (type === 'gb') {
    return {
      type,
      account_number: details.account_number,
      sort_code: details.sort_code,
    };
  }
  if (type === 'iban') {
    return {
      type,
      account_number: details.account_number ?? details.iban,
      bic: details.bic,
      country: details.country ?? input.countryCode,
    };
  }
  if (type === 'pix') {
    return {
      type,
      ...(details.pix_key ? { pix_key: details.pix_key } : {}),
      ...(details.br_code ? { br_code: details.br_code } : {}),
      ...(details.document_number ? { document_number: details.document_number } : {}),
    };
  }
  return {
    type,
    account_number: details.account_number,
    bic: details.bic,
    category: details.category,
    purpose_of_funds: details.purpose_of_funds ? [details.purpose_of_funds] : undefined,
    short_business_description: details.short_business_description,
  };
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object' ? (value as Record<string, unknown>) : null;
}

export class PrivyFiatAdapter {
  readonly provider = PROVIDER;

  constructor(
    private readonly client: PrivyClient = getPrivyClient(),
    private readonly stubMode = isStubMode(),
  ) {}

  async createDepositAccount(input: CreateDepositAccountInput): Promise<ProviderDepositAccount> {
    if (this.stubMode) {
      const id = stubDepositId(input.walletId, input.currency);
      const existing = stubDeposits.get(id);
      if (existing) {
        return existing.account;
      }
      const instructions = stubInstructions(input.currency);
      const rail = defaultRailForCurrency(input.currency);
      const account: ProviderDepositAccount = {
        ref: { provider: PROVIDER, id },
        walletId: input.walletId,
        currency: normaliseFiatCurrency(input.currency),
        rail,
        paymentRails: instructions.paymentRails,
        destinationAsset: input.destinationAsset.toUpperCase(),
        destinationChain: input.destinationChain,
        status: 'activated',
        environment: 'sandbox',
        instructions,
        displaySummary: {
          bankName: instructions.bankName,
          holderName: instructions.accountName,
          last4: lastFour(instructions.accountNumber ?? instructions.iban),
          rail,
        },
      };
      stubDeposits.set(id, { account });
      return account;
    }

    const raw = await this.client.request({
      method: 'POST',
      path: `/wallets/${encodePath(input.walletId)}/deposit_accounts/fiat`,
      idempotencyKey: input.idempotencyKey,
      idempotencyHeader: 'Idempotency-Key',
      body: {
        provider: PRIVY_FIAT_PROVIDER,
        environment: bridgeEnvironment(),
        source: { currency: toPrivyCurrency(input.currency) },
        destination: {
          asset: toPrivyAsset(input.destinationAsset),
          chain: toPrivyChain(input.destinationChain),
        },
      },
      schema: createDepositResponseSchema,
    });
    return mapDepositAccount(raw.fiat_deposit_account);
  }

  async listDepositAccounts(walletId: string): Promise<readonly ProviderDepositAccount[]> {
    if (this.stubMode) {
      return [...stubDeposits.values()]
        .filter((entry) => entry.account.walletId === walletId)
        .map((entry) => entry.account);
    }
    const accounts = await this.client.request({
      method: 'GET',
      path: `/wallets/${encodePath(walletId)}/deposit_accounts/fiat`,
      query: { provider: PRIVY_FIAT_PROVIDER, environment: bridgeEnvironment() },
      schema: listDepositResponseSchema,
    });
    return (accounts.deposit_accounts ?? accounts.fiat_deposit_accounts ?? []).map(mapDepositAccount);
  }

  async getDepositAccount(
    walletId: string,
    depositAccountId: string,
  ): Promise<ProviderDepositAccount | null> {
    if (this.stubMode) {
      return stubDeposits.get(depositAccountId)?.account ?? null;
    }
    try {
      const raw = await this.client.request({
        method: 'GET',
        path: `/wallets/${encodePath(walletId)}/deposit_accounts/fiat/${encodePath(depositAccountId)}`,
        schema: getDepositResponseSchema,
      });
      return mapDepositAccount('fiat_deposit_account' in raw ? raw.fiat_deposit_account : raw);
    } catch (error) {
      if (error instanceof AdapterError && error.statusCode === 404) {
        return null;
      }
      throw error;
    }
  }

  async registerExternalAccount(input: RegisterExternalAccountInput): Promise<ProviderPayoutAccount> {
    if (this.stubMode) {
      const digest = createHash('sha256')
        .update(`${input.subjectId}:${input.rail}:${JSON.stringify(input.details)}`)
        .digest('hex')
        .slice(0, 12);
      const id = `fa_stub_${digest}`;
      const existing = stubExternals.get(id);
      if (existing) {
        return existing.account;
      }
      const last4 = lastFour(
        input.details.account_number ?? input.details.iban ?? input.details.pix_key ?? digest,
      );
      const account: ProviderPayoutAccount = {
        ref: { provider: PROVIDER, id },
        subjectId: input.subjectId,
        currency: normaliseFiatCurrency(input.currency),
        rail: input.rail,
        holderName: input.accountHolderName,
        bankName: input.bankName ?? null,
        last4,
        maskedIdentifier: maskIdentifier(last4),
      };
      stubExternals.set(id, { account });
      return account;
    }

    const path =
      input.subjectKind === 'organization'
        ? `/organizations/${encodePath(input.subjectId)}/external_fiat_accounts`
        : `/users/${encodePath(input.subjectId)}/external_fiat_accounts`;
    const body: Record<string, unknown> = {
      provider: PRIVY_FIAT_PROVIDER,
      environment: bridgeEnvironment(),
      currency: toPrivyCurrency(input.currency),
      account_owner_name: input.accountHolderName,
      account: buildAccountObject(input),
    };
    if (input.bankName) {
      body.bank_name = input.bankName;
    }
    if (input.address) {
      body.address = input.address;
    }
    const raw = await this.client.request({
      method: 'POST',
      path,
      idempotencyKey: input.idempotencyKey,
      body,
      schema: createExternalResponseSchema,
    });
    return mapExternalAccount(raw.external_fiat_account);
  }

  async listExternalAccounts(
    subjectId: string,
    subjectKind: 'user' | 'organization',
  ): Promise<readonly ProviderPayoutAccount[]> {
    if (this.stubMode) {
      return [...stubExternals.values()]
        .filter((entry) => entry.account.subjectId === subjectId)
        .map((entry) => entry.account);
    }
    const path =
      subjectKind === 'organization'
        ? `/organizations/${encodePath(subjectId)}/external_fiat_accounts`
        : `/users/${encodePath(subjectId)}/external_fiat_accounts`;
    const accounts = await this.client.request({
      method: 'GET',
      path,
      query: { provider: PRIVY_FIAT_PROVIDER, environment: bridgeEnvironment() },
      schema: listExternalResponseSchema,
    });
    return (accounts.accounts ?? []).map(mapExternalAccount);
  }

  async getExternalAccount(
    subjectId: string,
    subjectKind: 'user' | 'organization',
    accountId: string,
  ): Promise<ProviderPayoutAccount | null> {
    if (this.stubMode) {
      return stubExternals.get(accountId)?.account ?? null;
    }
    const path =
      subjectKind === 'organization'
        ? `/organizations/${encodePath(subjectId)}/external_fiat_accounts/${encodePath(accountId)}`
        : `/users/${encodePath(subjectId)}/external_fiat_accounts/${encodePath(accountId)}`;
    try {
      const raw = await this.client.request({
        method: 'GET',
        path,
        schema: getExternalResponseSchema,
      });
      return mapExternalAccount('external_fiat_account' in raw ? raw.external_fiat_account : raw);
    } catch (error) {
      if (error instanceof AdapterError && error.statusCode === 404) {
        return null;
      }
      throw error;
    }
  }

  async createPayout(input: CreatePayoutInput): Promise<ProviderWalletAction> {
    if (this.stubMode) {
      const id = `wa_stub_${createHash('sha256').update(input.idempotencyKey).digest('hex').slice(0, 16)}`;
      const existing = stubActions.get(id);
      if (existing) {
        return existing.action;
      }
      const action: ProviderWalletAction = {
        id,
        walletId: input.walletId,
        status: 'pending',
        sourceAmount: input.amount,
        sourceAsset: input.amount.asset,
        sourceChain: input.chain,
        fiatAccountId: input.fiatAccountId,
        failureReason: null,
        onChainConfirmed: false,
        retryable: false,
        steps: [],
      };
      stubActions.set(id, { action });
      return action;
    }

    const raw = await this.client.request({
      method: 'POST',
      path: `/wallets/${encodePath(input.walletId)}/payout/fiat`,
      idempotencyKey: input.idempotencyKey,
      body: withUserAuthorization(
        {
          source: {
            asset: toPrivyAsset(input.amount.asset),
            chain: toPrivyChain(input.chain),
            amount: toPrivyAmount(input.amount),
          },
          destination: { fiat_account_id: input.fiatAccountId },
        },
        input.authorization,
      ),
      schema: walletActionSchema,
    });
    return mapWalletAction(raw);
  }

  async getWalletAction(walletId: string, actionId: string): Promise<ProviderWalletAction | null> {
    if (this.stubMode) {
      return stubActions.get(actionId)?.action ?? null;
    }
    try {
      const raw = await this.client.request({
        method: 'GET',
        path: `/wallets/${encodePath(walletId)}/actions/${encodePath(actionId)}`,
        schema: walletActionSchema,
      });
      return mapWalletAction(raw);
    } catch (error) {
      if (error instanceof AdapterError && error.statusCode === 404) {
        return null;
      }
      throw error;
    }
  }

  parseWebhook(payload: unknown): PrivyFiatWebhookEvent | null {
    const body = asRecord(payload);
    if (!body || typeof body.type !== 'string') {
      return null;
    }
    const type = body.type;
    const data = asRecord(body.data) ?? body;

    if (type.startsWith('wallet.deposit_account.deposit_')) {
      const stage = type.endsWith('completed')
        ? 'completed'
        : type.endsWith('failed')
          ? 'failed'
          : 'started';
      const source = asRecord(data.source);
      const destination = asRecord(data.destination);
      const depositAccountId =
        (typeof body.deposit_account_id === 'string' && body.deposit_account_id) ||
        (typeof data.deposit_account_id === 'string' && data.deposit_account_id) ||
        null;
      const walletId =
        (typeof body.wallet_id === 'string' && body.wallet_id) ||
        (typeof data.wallet_id === 'string' && data.wallet_id) ||
        null;
      if (!depositAccountId || !walletId) {
        return null;
      }
      const sourceCurrency = typeof source?.currency === 'string' ? source.currency : 'USD';
      const destAsset = typeof destination?.asset === 'string' ? destination.asset : 'usdc';
      const destChainCode = typeof destination?.chain === 'string' ? destination.chain : 'base';
      const chain = fromPrivyChain(destChainCode);
      let sourceAmount: Money | null = null;
      let destinationAmount: Money | null = null;
      if (typeof source?.amount === 'string') {
        sourceAmount = fiatMoneyFromPrivy(source.amount, sourceCurrency);
      }
      if (typeof destination?.amount === 'string' && chain) {
        destinationAmount = cryptoMoneyFromPrivy(destination.amount, destAsset, chain);
      }
      return {
        kind: 'deposit',
        stage,
        providerDepositId:
          typeof body.provider_deposit_id === 'string'
            ? body.provider_deposit_id
            : typeof data.provider_deposit_id === 'string'
              ? data.provider_deposit_id
              : null,
        depositAccountId,
        walletId,
        sourceAmount,
        destinationAmount,
        chain,
        txHash: typeof destination?.transaction_hash === 'string' ? destination.transaction_hash : null,
        paymentRail: typeof source?.payment_rail === 'string' ? source.payment_rail : null,
        senderName: typeof source?.sender_name === 'string' ? source.sender_name : null,
        failureReason:
          typeof data.reason === 'string'
            ? data.reason
            : typeof data.reason_code === 'string'
              ? data.reason_code
              : null,
        retryable: false,
      };
    }

    if (type.startsWith('wallet_action.payout.')) {
      const stage = type.endsWith('succeeded')
        ? 'succeeded'
        : type.endsWith('rejected')
          ? 'rejected'
          : type.endsWith('failed')
            ? 'failed'
            : 'created';
      const actionId =
        (typeof body.id === 'string' && body.id) ||
        (typeof data.id === 'string' && data.id) ||
        null;
      if (!actionId) {
        return null;
      }
      const sourceAsset =
        (typeof body.source_asset === 'string' && body.source_asset) ||
        (typeof data.source_asset === 'string' && data.source_asset) ||
        (typeof asRecord(data.source)?.asset === 'string' ? String(asRecord(data.source)?.asset) : 'usdc');
      const sourceChainCode =
        (typeof body.source_chain === 'string' && body.source_chain) ||
        (typeof data.source_chain === 'string' && data.source_chain) ||
        (typeof asRecord(data.source)?.chain === 'string' ? String(asRecord(data.source)?.chain) : 'base');
      const sourceAmountRaw =
        (typeof body.source_amount === 'string' && body.source_amount) ||
        (typeof data.source_amount === 'string' && data.source_amount) ||
        (typeof asRecord(data.source)?.amount === 'string' ? String(asRecord(data.source)?.amount) : null);
      const chain = fromPrivyChain(sourceChainCode);
      const steps = Array.isArray(data.steps) ? data.steps : Array.isArray(body.steps) ? body.steps : [];
      const onChainConfirmed = onChainStepConfirmed(
        steps.filter((step): step is Record<string, unknown> => typeof step === 'object' && step !== null),
      );
      return {
        kind: 'payout',
        stage,
        actionId,
        walletId:
          (typeof body.wallet_id === 'string' && body.wallet_id) ||
          (typeof data.wallet_id === 'string' && data.wallet_id) ||
          null,
        sourceAmount:
          sourceAmountRaw && chain ? cryptoMoneyFromPrivy(sourceAmountRaw, sourceAsset, chain) : null,
        chain,
        fiatAccountId:
          (typeof body.destination_fiat_account_id === 'string' && body.destination_fiat_account_id) ||
          (typeof data.destination_fiat_account_id === 'string' && data.destination_fiat_account_id) ||
          (typeof asRecord(data.destination)?.fiat_account_id === 'string'
            ? String(asRecord(data.destination)?.fiat_account_id)
            : null),
        failureReason:
          typeof body.failure_reason === 'string'
            ? body.failure_reason
            : typeof data.failure_reason === 'string'
              ? data.failure_reason
              : null,
        onChainConfirmed,
        retryable: payoutRetryable({ status: stage, onChainConfirmed }),
      };
    }

    return null;
  }

  /** Card onramp stays client-side; the server only names the destination. */
  cardOnrampDestination(walletAddress: string): {
    readonly chain: string;
    readonly asset: string;
    readonly address: string;
    readonly environment: 'sandbox' | 'production';
    readonly sourceAssets: readonly string[];
  } {
    const chain = primaryChain().isTestnet ? CHAIN_BASE : primaryChain().caip2;
    const token = requireToken(chain, 'USDC');
    return {
      chain,
      asset: token.address,
      address: walletAddress,
      environment: bridgeEnvironment(),
      sourceAssets: ['usd', 'eur'],
    };
  }

  emptyStandingAmount(currency: string): Money {
    return zeroMoney(2, normaliseFiatCurrency(currency));
  }
}

let instance: PrivyFiatAdapter | null = null;

export function getPrivyFiatAdapter(): PrivyFiatAdapter {
  if (!instance) {
    instance = new PrivyFiatAdapter();
  }
  return instance;
}

export function resetPrivyFiatAdapter(): void {
  instance = null;
  stubDeposits.clear();
  stubExternals.clear();
  stubActions.clear();
}

/** Test helper: mark a stub payout as settled so a poll can observe it. */
export function stubSettlePayout(actionId: string, status: 'succeeded' | 'rejected' | 'failed'): void {
  const current = stubActions.get(actionId);
  if (!current) {
    return;
  }
  current.action = {
    ...current.action,
    status,
    retryable: status === 'rejected',
    onChainConfirmed: status === 'failed',
  };
}
