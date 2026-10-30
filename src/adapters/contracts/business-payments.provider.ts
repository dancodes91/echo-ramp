/**
 * Business-to-business payments. The provider holds the USD account.
 * Rheza stores references and normalised amounts, never the provider payload.
 */
import type { ProviderId } from './common.js';

export type BusinessPaymentKind = 'instant' | 'escrow' | 'fee' | 'deposit' | 'internal';

export type BusinessPaymentDirection = 'out' | 'in' | 'internal';

/** Our status. The provider's own word is kept beside it. */
export type BusinessPaymentStatus =
  | 'created'
  | 'submitted'
  | 'pending'
  | 'completed'
  | 'failed'
  | 'cancelled'
  | 'unknown';

export type EscrowRole = 'payer' | 'recipient';

export type EscrowStatus =
  | 'created'
  | 'submitted'
  | 'pending_acceptance'
  | 'locked'
  | 'fulfillment_pending'
  | 'cancellation_pending'
  | 'completed'
  | 'cancelled'
  | 'failed'
  | 'unknown';

export interface BusinessProfile {
  readonly userRef: string;
  readonly businessRef: string;
  readonly businessName: string;
}

export interface BusinessWallet {
  readonly ref: string;
  readonly nickname: string | null;
  readonly currency: 'USD';
  /** Integer cents. */
  readonly availableCents: string;
  readonly status: string | null;
}

export interface BusinessPayment {
  readonly providerPaymentId: string;
  readonly kind: BusinessPaymentKind;
  readonly direction: BusinessPaymentDirection;
  readonly counterpartyBusinessRef: string | null;
  readonly counterpartyName: string | null;
  readonly senderWalletRef: string | null;
  readonly amountCents: string;
  readonly currency: 'USD';
  readonly status: BusinessPaymentStatus;
  readonly providerStatus: string;
  readonly description: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface ProviderEscrow {
  readonly providerProgrammableId: string;
  readonly providerProgrammableRef: string | null;
  readonly providerContractId: string | null;
  readonly providerDeliveryId: string | null;
  readonly providerCancellationId: string | null;
  readonly role: EscrowRole;
  readonly payerInitiated: boolean;
  readonly counterpartyBusinessRef: string;
  readonly counterpartyName: string | null;
  readonly senderWalletRef: string | null;
  readonly amountCents: string;
  readonly feeCents: string | null;
  readonly status: EscrowStatus;
  readonly providerStatus: string;
  readonly description: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface SendInstantPaymentInput {
  readonly senderWalletRef: string;
  readonly recipientBusinessRef: string;
  readonly amountCents: string;
  readonly description: string;
}

export interface CreateProviderEscrowInput {
  readonly initiator: 'payer' | 'recipient';
  readonly counterpartyBusinessRef: string;
  readonly walletRef: string;
  readonly amountCents: string;
  readonly description: string;
}

export interface RespondToEscrowInput {
  readonly contractId: string;
  readonly decision: 'accepted' | 'declined' | 'cancelled';
  /** Which of our wallets to name when accepting. */
  readonly walletSide?: 'sender' | 'recipient';
  readonly walletRef?: string;
}

export interface FulfilEscrowInput {
  readonly moneyflowId: string;
  readonly deliveryId: string | null;
  readonly as: EscrowRole;
}

export interface CancelEscrowInput {
  readonly moneyflowId: string;
  readonly contractId: string | null;
  readonly cancellationId: string | null;
  readonly phase: 'contract' | 'request_cancellation' | 'accept_cancellation';
  readonly decision: 'cancelled' | 'declined';
}

export interface BusinessPaymentsProvider {
  readonly provider: Extract<ProviderId, 'n3xt'>;

  whoami(): Promise<BusinessProfile>;

  listWallets(): Promise<readonly BusinessWallet[]>;

  listPayments(limit?: number): Promise<readonly BusinessPayment[]>;

  getPayment(providerPaymentId: string): Promise<BusinessPayment | null>;

  /** GET-only lookup of a payment whose description carries our internal id. */
  findPaymentByRef(internalId: string, amountCents: string): Promise<BusinessPayment | null>;

  /**
   * One HTTP create. The caller decides whether a failure was sent.
   * Implementations must not retry the POST.
   */
  sendInstantPayment(input: SendInstantPaymentInput): Promise<{ providerPaymentId: string }>;

  createEscrow(input: CreateProviderEscrowInput): Promise<{ providerProgrammableId: string }>;

  respondToEscrow(input: RespondToEscrowInput): Promise<void>;

  fulfilEscrow(input: FulfilEscrowInput): Promise<void>;

  cancelEscrow(input: CancelEscrowInput): Promise<void>;

  getEscrow(providerProgrammableId: string): Promise<ProviderEscrow | null>;

  listEscrows(limit?: number): Promise<readonly ProviderEscrow[]>;
}
