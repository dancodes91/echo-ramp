/**
 * N3XT's business-payments API behind the provider contract.
 * Reads are retried only by the client (one 401). Creates are a single POST.
 */
import { isStubMode, useProviderLiveHttp } from '../../lib/adapter-mode.js';
import { ConfigurationError } from '../../errors/configuration.error.js';
import { N3xtApiError, n3xtClient, type N3xtClient } from './n3xt.client.js';
import {
  centsToUsd,
    descriptionHasRhezaRef,
    n3xtCreatedSchema,
  n3xtPaymentListSchema,
  n3xtPaymentSchema,
  n3xtProgrammableListSchema,
  n3xtProgrammableSchema,
  n3xtUserSchema,
  n3xtWalletListSchema,
  parsePaymentList,
  parseProgrammableList,
  rhezaRef,
  toBusinessPayment,
  toBusinessProfile,
  toBusinessWallet,
  toPublicNddWallet,
  toProviderEscrow,
} from './n3xt-map.js';
import { n3xtStubFor } from './n3xt.stub.js';
import type {
  BusinessPaymentsProvider,
  BusinessPayment,
  BusinessProfile,
  BusinessWallet,
  CancelEscrowInput,
  CreateProviderEscrowInput,
  FulfilEscrowInput,
  ProviderEscrow,
  RespondToEscrowInput,
  SendInstantPaymentInput,
} from '../contracts/business-payments.provider.js';

const PAGE = 100;
const MAX_ROWS = 500;

export class N3xtAdapter implements BusinessPaymentsProvider {
  readonly provider = 'n3xt' as const;
  private cachedProfile: BusinessProfile | null = null;

  constructor(
    private readonly client: N3xtClient,
    private readonly alias: string,
  ) {}

  async whoami(): Promise<BusinessProfile> {
    return this.profile();
  }

  async listWallets(): Promise<readonly BusinessWallet[]> {
    const payload = await this.client.request(this.alias, {
      method: 'GET',
      path: '/wallets',
      schema: n3xtWalletListSchema,
    });
    return payload.flatMap((wallet) => {
      const mapped = toBusinessWallet(wallet);
      return mapped ? [mapped] : [];
    });
  }

  async listPublicNddWallets(): Promise<readonly { ref: string; nickname: string | null; contract: null }[]> {
    const payload = await this.client.request(this.alias, {
      method: 'GET',
      path: '/wallets',
      schema: n3xtWalletListSchema,
    });
    return payload.flatMap((wallet) => {
      const mapped = toPublicNddWallet(wallet);
      return mapped ? [mapped] : [];
    });
  }

  async listPayments(limit = 100): Promise<readonly BusinessPayment[]> {
    const profile = await this.profile();
    const rows = await this.collect(limit, async (offset) => {
      const payload = await this.client.request(this.alias, {
        method: 'GET',
        path: '/payments',
        query: {
          limit: String(PAGE),
          offset: String(offset),
          orderBy: 'createdAt',
          order: 'desc',
        },
        schema: n3xtPaymentListSchema,
      });
      return parsePaymentList(payload);
    });
    return rows.map((row) => toBusinessPayment(row, profile.businessRef));
  }

  async getPayment(providerPaymentId: string): Promise<BusinessPayment | null> {
    try {
      const payload = await this.client.request(this.alias, {
        method: 'GET',
        path: `/payments/${providerPaymentId}`,
        schema: n3xtPaymentSchema,
      });
      return toBusinessPayment(payload, (await this.profile()).businessRef);
    } catch (error) {
      if (error instanceof N3xtApiError && error.statusCode === 404) {
        return null;
      }
      throw error;
    }
  }

  async findPaymentByRef(internalId: string, amountCents: string): Promise<BusinessPayment | null> {
    const profile = await this.profile();
    const payload = await this.client.request(this.alias, {
      method: 'GET',
      path: '/payments',
      query: { description: rhezaRef(internalId), limit: '20' },
      schema: n3xtPaymentListSchema,
    });
    const rows = parsePaymentList(payload).map((row) => toBusinessPayment(row, profile.businessRef));
    return (
      rows.find(
        (row) =>
          descriptionHasRhezaRef(row.description, internalId) &&
          row.amountCents === amountCents &&
          row.kind !== 'fee',
      ) ?? null
    );
  }

  async sendInstantPayment(input: SendInstantPaymentInput): Promise<{ providerPaymentId: string }> {
    const created = await this.client.request(this.alias, {
      method: 'POST',
      path: '/payments/instant',
      schema: n3xtCreatedSchema,
      body: {
        amount: centsToUsd(input.amountCents),
        senderWalletId: input.senderWalletRef,
        recipientBusinessId: input.recipientBusinessRef,
        description: input.description,
      },
    });
    return { providerPaymentId: created.id };
  }

  async createEscrow(input: CreateProviderEscrowInput): Promise<{ providerProgrammableId: string }> {
    const amount = centsToUsd(input.amountCents);
    const body =
      input.initiator === 'payer'
        ? {
            counterPartyId: input.counterpartyBusinessRef,
            senderWalletId: input.walletRef,
            amount,
            description: input.description,
          }
        : {
            counterPartyId: input.counterpartyBusinessRef,
            recipientWalletId: input.walletRef,
            amount,
            description: input.description,
          };
    const created = await this.client.request(this.alias, {
      method: 'POST',
      path: '/payments/programmable',
      query: { initiator: input.initiator },
      schema: n3xtCreatedSchema,
      body,
    });
    return { providerProgrammableId: created.id };
  }

  async respondToEscrow(input: RespondToEscrowInput): Promise<void> {
    const body =
      input.decision === 'accepted'
        ? input.walletSide === 'recipient'
          ? { status: 'accepted', recipientWalletId: input.walletRef }
          : { status: 'accepted', senderWalletId: input.walletRef }
        : { status: input.decision };
    await this.client.request(this.alias, {
      method: 'PATCH',
      path: `/payments/programmable/request/${input.contractId}`,
      query: { requestType: 'payment' },
      body,
      allowEmpty: true,
    });
  }

  async fulfilEscrow(input: FulfilEscrowInput): Promise<void> {
    if (input.as === 'recipient') {
      await this.client.request(this.alias, {
        method: 'PUT',
        path: `/payments/programmable/${input.moneyflowId}/fulfillment`,
        allowEmpty: true,
      });
      return;
    }
    if (!input.deliveryId) {
      throw new N3xtApiError('N3XT has no delivery request to release', 'rejected', false, 409);
    }
    await this.client.request(this.alias, {
      method: 'PATCH',
      path: `/payments/programmable/request/${input.deliveryId}`,
      query: { requestType: 'fulfillment' },
      body: { status: 'accepted' },
      allowEmpty: true,
    });
  }

  async cancelEscrow(input: CancelEscrowInput): Promise<void> {
    if (input.phase === 'request_cancellation') {
      await this.client.request(this.alias, {
        method: 'PUT',
        path: `/payments/programmable/${input.moneyflowId}/cancellation`,
        allowEmpty: true,
      });
      return;
    }
    const requestId = input.phase === 'accept_cancellation' ? input.cancellationId : input.contractId;
    if (!requestId) {
      throw new N3xtApiError('N3XT request id is missing', 'rejected', false, 409);
    }
    await this.client.request(this.alias, {
      method: 'PATCH',
      path: `/payments/programmable/request/${requestId}`,
      query: {
        requestType: input.phase === 'accept_cancellation' ? 'cancellation' : 'payment',
      },
      body:
        input.phase === 'accept_cancellation'
          ? { status: 'accepted' }
          : { status: input.decision },
      allowEmpty: true,
    });
  }

  async getEscrow(providerProgrammableId: string): Promise<ProviderEscrow | null> {
    try {
      const payload = await this.client.request(this.alias, {
        method: 'GET',
        path: `/payments/programmable/${providerProgrammableId}`,
        schema: n3xtProgrammableSchema,
      });
      return toProviderEscrow(payload, (await this.profile()).businessRef);
    } catch (error) {
      if (error instanceof N3xtApiError && error.statusCode === 404) {
        return null;
      }
      throw error;
    }
  }

  async listEscrows(limit = 100): Promise<readonly ProviderEscrow[]> {
    const profile = await this.profile();
    const rows = await this.collect(limit, async (offset) => {
      const payload = await this.client.request(this.alias, {
        method: 'GET',
        path: '/payments/programmable',
        query: {
          limit: String(PAGE),
          offset: String(offset),
          orderBy: 'createdAt',
          order: 'desc',
        },
        schema: n3xtProgrammableListSchema,
      });
      return parseProgrammableList(payload);
    });
    return rows.map((row) => toProviderEscrow(row, profile.businessRef));
  }

  private async profile(): Promise<BusinessProfile> {
    if (!this.cachedProfile) {
      const user = await this.client.request(this.alias, {
        method: 'GET',
        path: '/users/me',
        schema: n3xtUserSchema,
      });
      this.cachedProfile = toBusinessProfile(user);
    }
    return this.cachedProfile;
  }

  private async collect<T>(
    limit: number,
    load: (offset: number) => Promise<readonly T[]>,
  ): Promise<T[]> {
    const cap = Math.min(Math.max(limit, 1), MAX_ROWS);
    const collected: T[] = [];
    let offset = 0;
    while (collected.length < cap && offset < MAX_ROWS) {
      const page = await load(offset);
      if (page.length === 0) {
        break;
      }
      collected.push(...page);
      offset += page.length;
      const total = (page[0] as { totalCount?: number } | undefined)?.totalCount;
      if (page.length < PAGE || (typeof total === 'number' && offset >= total)) {
        break;
      }
    }
    return collected.slice(0, cap);
  }
}

export function businessPaymentsProviderFor(alias: string): BusinessPaymentsProvider {
  if (useProviderLiveHttp('n3xt')) {
    return new N3xtAdapter(n3xtClient, alias);
  }
  if (!isStubMode()) {
    throw new ConfigurationError('N3XT is not configured');
  }
  return n3xtStubFor(alias);
}
