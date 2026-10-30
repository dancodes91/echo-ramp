/**
 * In-process N3XT stand-in for stub mode and tests.
 * It does not invent N3XT's fee. Two aliases share one store so a payment
 * from one stub business can land in the other.
 */
import { createHash } from 'node:crypto';

import { N3xtApiError } from './n3xt.client.js';
import type {
  BusinessPaymentsProvider,
  BusinessPayment,
  BusinessProfile,
  BusinessWallet,
  CancelEscrowInput,
  CreateProviderEscrowInput,
  EscrowStatus,
  FulfilEscrowInput,
  ProviderEscrow,
  RespondToEscrowInput,
  SendInstantPaymentInput,
} from '../contracts/business-payments.provider.js';

interface StubWallet {
  ref: string;
  nickname: string;
  availableCents: bigint;
}

interface StubBusiness {
  alias: string;
  profile: BusinessProfile;
  wallets: StubWallet[];
}

interface StubPayment extends BusinessPayment {
  senderBusinessRef: string;
}

interface StubEscrow {
  providerProgrammableId: string;
  providerProgrammableRef: string | null;
  providerContractId: string | null;
  providerDeliveryId: string | null;
  providerCancellationId: string | null;
  role: 'payer' | 'recipient';
  payerInitiated: boolean;
  counterpartyBusinessRef: string;
  counterpartyName: string | null;
  senderWalletRef: string | null;
  recipientWalletRef: string | null;
  amountCents: string;
  feeCents: string | null;
  status: EscrowStatus;
  providerStatus: string;
  description: string | null;
  createdAt: string;
  updatedAt: string;
  authorBusinessRef: string;
}

const businesses = new Map<string, StubBusiness>();
const payments: StubPayment[] = [];
const escrows: StubEscrow[] = [];

function stableId(seed: string): string {
  const hex = createHash('sha256').update(seed).digest('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-a${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

function ensureBusiness(alias: string): StubBusiness {
  const existing = businesses.get(alias);
  if (existing) {
    return existing;
  }
  const businessRef = stableId(`business:${alias}`);
  const created: StubBusiness = {
    alias,
    profile: {
      userRef: stableId(`user:${alias}`),
      businessRef,
      businessName: alias,
    },
    wallets: [
      {
        ref: stableId(`wallet:${alias}`),
        nickname: 'Default Wallet',
        availableCents: 100_000n,
      },
    ],
  };
  businesses.set(alias, created);
  return created;
}

function businessByRef(ref: string): StubBusiness | null {
  for (const business of businesses.values()) {
    if (business.profile.businessRef === ref) {
      return business;
    }
  }
  return null;
}

function wallet(business: StubBusiness, ref: string): StubWallet | null {
  return business.wallets.find((item) => item.ref === ref) ?? null;
}

export function resetN3xtStub(): void {
  businesses.clear();
  payments.length = 0;
  escrows.length = 0;
}

export class N3xtStub implements BusinessPaymentsProvider {
  readonly provider = 'n3xt' as const;

  constructor(private readonly alias: string) {}

  async whoami(): Promise<BusinessProfile> {
    return ensureBusiness(this.alias).profile;
  }

  async listWallets(): Promise<readonly BusinessWallet[]> {
    return ensureBusiness(this.alias).wallets.map((item) => ({
      ref: item.ref,
      nickname: item.nickname,
      currency: 'USD' as const,
      availableCents: item.availableCents.toString(),
      status: 'active',
    }));
  }

  async listPayments(): Promise<readonly BusinessPayment[]> {
    const ref = ensureBusiness(this.alias).profile.businessRef;
    return payments.flatMap((payment) => {
      if (payment.senderBusinessRef === ref) {
        return [this.asPayment(payment, 'out', payment.counterpartyBusinessRef, payment.counterpartyName)];
      }
      if (payment.counterpartyBusinessRef === ref) {
        return [
          this.asPayment(
            payment,
            'in',
            payment.senderBusinessRef,
            businessByRef(payment.senderBusinessRef)?.profile.businessName ?? null,
          ),
        ];
      }
      return [];
    });
  }

  async getPayment(providerPaymentId: string): Promise<BusinessPayment | null> {
    const rows = await this.listPayments();
    return rows.find((payment) => payment.providerPaymentId === providerPaymentId) ?? null;
  }

  async findPaymentByRef(internalId: string, amountCents: string): Promise<BusinessPayment | null> {
    const rows = await this.listPayments();
    return (
      rows.find(
        (payment) =>
          payment.description?.includes(internalId) && payment.amountCents === amountCents,
      ) ?? null
    );
  }

  async sendInstantPayment(input: SendInstantPaymentInput): Promise<{ providerPaymentId: string }> {
    const sender = ensureBusiness(this.alias);
    const source = wallet(sender, input.senderWalletRef);
    const amount = BigInt(input.amountCents);
    if (!source || source.availableCents < amount) {
      throw new N3xtApiError('insufficient balance', 'rejected', true, 422);
    }
    source.availableCents -= amount;
    const recipient = businessByRef(input.recipientBusinessRef);
    const recipientWallet = recipient?.wallets[0];
    if (recipientWallet) {
      recipientWallet.availableCents += amount;
    }
    const now = new Date().toISOString();
    const payment: StubPayment = {
      providerPaymentId: stableId(`pay:${payments.length}:${input.description}`),
      kind: 'instant',
      direction: 'out',
      senderBusinessRef: sender.profile.businessRef,
      counterpartyBusinessRef: input.recipientBusinessRef,
      counterpartyName: recipient?.profile.businessName ?? null,
      senderWalletRef: input.senderWalletRef,
      amountCents: input.amountCents,
      currency: 'USD',
      status: 'completed',
      providerStatus: 'completed',
      description: input.description,
      createdAt: now,
      updatedAt: now,
    };
    payments.push(payment);
    return { providerPaymentId: payment.providerPaymentId };
  }

  async createEscrow(input: CreateProviderEscrowInput): Promise<{ providerProgrammableId: string }> {
    const author = ensureBusiness(this.alias);
    const now = new Date().toISOString();
    const escrow: StubEscrow = {
      providerProgrammableId: stableId(`escrow:${escrows.length}:${input.description}`),
      providerProgrammableRef: stableId(`escrow-ref:${escrows.length}`),
      providerContractId: stableId(`contract:${escrows.length}`),
      providerDeliveryId: null,
      providerCancellationId: null,
      role: input.initiator,
      payerInitiated: input.initiator === 'payer',
      counterpartyBusinessRef: input.counterpartyBusinessRef,
      counterpartyName: businessByRef(input.counterpartyBusinessRef)?.profile.businessName ?? null,
      senderWalletRef: input.initiator === 'payer' ? input.walletRef : null,
      recipientWalletRef: input.initiator === 'recipient' ? input.walletRef : null,
      amountCents: input.amountCents,
      feeCents: null,
      status: 'pending_acceptance',
      providerStatus: 'contract_pending',
      description: input.description,
      createdAt: now,
      updatedAt: now,
      authorBusinessRef: author.profile.businessRef,
    };
    escrows.push(escrow);
    return { providerProgrammableId: escrow.providerProgrammableId };
  }

  async respondToEscrow(input: RespondToEscrowInput): Promise<void> {
    const escrow = this.requireEscrowByContract(input.contractId);
    if (input.decision !== 'accepted') {
      this.setStatus(escrow, 'cancelled', 'not_contracted');
      return;
    }
    const amount = BigInt(escrow.amountCents);
    const payerRef = escrow.payerInitiated ? escrow.authorBusinessRef : escrow.counterpartyBusinessRef;
    const payer = businessByRef(payerRef);
    const payerWalletRef = input.walletSide === 'sender' ? input.walletRef : escrow.senderWalletRef;
    const payerWallet = payer && payerWalletRef ? wallet(payer, payerWalletRef) : payer?.wallets[0] ?? null;
    if (!payerWallet || payerWallet.availableCents < amount) {
      throw new N3xtApiError('insufficient balance', 'rejected', true, 422);
    }
    payerWallet.availableCents -= amount;
    if (input.walletRef && input.walletSide === 'recipient') {
      escrow.recipientWalletRef = input.walletRef;
    }
    if (input.walletRef && input.walletSide === 'sender') {
      escrow.senderWalletRef = input.walletRef;
    }
    this.setStatus(escrow, 'locked', 'lockbox');
  }

  async fulfilEscrow(input: FulfilEscrowInput): Promise<void> {
    const escrow = this.requireEscrow(input.moneyflowId);
    if (input.as === 'recipient') {
      escrow.providerDeliveryId = stableId(`delivery:${escrow.providerProgrammableId}`);
      this.setStatus(escrow, 'fulfillment_pending', 'lockbox');
      return;
    }
    const amount = BigInt(escrow.amountCents);
    const recipientRef = escrow.payerInitiated ? escrow.counterpartyBusinessRef : escrow.authorBusinessRef;
    const recipient = businessByRef(recipientRef);
    if (recipient) {
      const destination = escrow.recipientWalletRef
        ? wallet(recipient, escrow.recipientWalletRef) ?? recipient.wallets[0]
        : recipient.wallets[0];
      if (destination) {
        destination.availableCents += amount;
      }
    }
    this.setStatus(escrow, 'completed', 'programmable_complete');
  }

  async cancelEscrow(input: CancelEscrowInput): Promise<void> {
    const escrow =
      input.phase === 'contract' && input.contractId
        ? this.requireEscrowByContract(input.contractId)
        : this.requireEscrow(input.moneyflowId);
    if (input.phase === 'contract') {
      this.setStatus(escrow, 'cancelled', 'not_contracted');
      return;
    }
    if (input.phase === 'request_cancellation') {
      escrow.providerCancellationId = stableId(`cancel:${escrow.providerProgrammableId}`);
      this.setStatus(escrow, 'cancellation_pending', 'lockbox');
      return;
    }
    const amount = BigInt(escrow.amountCents);
    const payerRef = escrow.payerInitiated ? escrow.authorBusinessRef : escrow.counterpartyBusinessRef;
    const payer = businessByRef(payerRef);
    const payerWallet = payer && escrow.senderWalletRef ? wallet(payer, escrow.senderWalletRef) : payer?.wallets[0];
    if (payerWallet) {
      payerWallet.availableCents += amount;
    }
    this.setStatus(escrow, 'cancelled', 'cancelled');
  }

  async getEscrow(providerProgrammableId: string): Promise<ProviderEscrow | null> {
    const escrow = escrows.find((item) => item.providerProgrammableId === providerProgrammableId);
    return escrow ? this.asView(escrow) : null;
  }

  async listEscrows(): Promise<readonly ProviderEscrow[]> {
    const ref = ensureBusiness(this.alias).profile.businessRef;
    return escrows
      .filter((escrow) => escrow.authorBusinessRef === ref || escrow.counterpartyBusinessRef === ref)
      .map((escrow) => this.asView(escrow));
  }

  private requireEscrow(id: string): StubEscrow {
    const escrow = escrows.find((item) => item.providerProgrammableId === id);
    if (!escrow) {
      throw new N3xtApiError('not found', 'rejected', false, 404);
    }
    return escrow;
  }

  private requireEscrowByContract(id: string): StubEscrow {
    const escrow = escrows.find((item) => item.providerContractId === id);
    if (!escrow) {
      throw new N3xtApiError('not found', 'rejected', false, 404);
    }
    return escrow;
  }

  private setStatus(escrow: StubEscrow, status: EscrowStatus, providerStatus: string): void {
    escrow.status = status;
    escrow.providerStatus = providerStatus;
    escrow.updatedAt = new Date().toISOString();
  }

  private asView(escrow: StubEscrow): ProviderEscrow {
    const ref = ensureBusiness(this.alias).profile.businessRef;
    const weAreAuthor = escrow.authorBusinessRef === ref;
    const role = weAreAuthor
      ? escrow.payerInitiated
        ? 'payer'
        : 'recipient'
      : escrow.payerInitiated
        ? 'recipient'
        : 'payer';
    return {
      ...escrow,
      role,
      counterpartyBusinessRef: weAreAuthor ? escrow.counterpartyBusinessRef : escrow.authorBusinessRef,
      counterpartyName: weAreAuthor
        ? escrow.counterpartyName
        : businessByRef(escrow.authorBusinessRef)?.profile.businessName ?? null,
    };
  }

  private asPayment(
    payment: StubPayment,
    direction: BusinessPayment['direction'],
    counterpartyBusinessRef: string | null,
    counterpartyName: string | null,
  ): BusinessPayment {
    return {
      providerPaymentId: payment.providerPaymentId,
      kind: payment.kind,
      direction,
      counterpartyBusinessRef,
      counterpartyName,
      senderWalletRef: payment.senderWalletRef,
      amountCents: payment.amountCents,
      currency: 'USD',
      status: payment.status,
      providerStatus: payment.providerStatus,
      description: payment.description,
      createdAt: payment.createdAt,
      updatedAt: payment.updatedAt,
    };
  }
}

export function n3xtStubFor(alias: string): BusinessPaymentsProvider {
  return new N3xtStub(alias);
}
