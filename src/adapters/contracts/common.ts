/**
 * Shared vocabulary for every provider contract.
 *
 * Nothing in here is provider-shaped: adapters translate their own payloads
 * into these types so provider response formats never travel inward.
 */
import type { Money, Rate } from '../../domain/money.js';
import type { MovementTransitionReason } from '../../domain/movement-state.js';
import type { VerificationTransitionReason } from '../../domain/verification-state.js';
import type {
  MovementCapability,
  MovementDirection,
  MovementStatus,
  VerificationStatus,
  VerificationSubjectType,
} from '../../types/index.js';

/** Closed set so a typo in a provider name fails to compile. */
export type ProviderId =
  | 'privy'
  | 'honeycoin'
  | 'avenia'
  | 'onmeta'
  | 'lydiam'
  | 'bcb'
  | 'plaid_us'
  | 'sumsub'
  | 'n3xt';

/** Mirrors `ADAPTER_MODE`. */
export type ProviderEnvironment = 'stub' | 'sandbox' | 'live';

/**
 * A provider's identifier for something. Always stored as a reference beside
 * our own primary key, never used as one.
 */
export interface ProviderRef {
  readonly provider: ProviderId;
  readonly id: string;
}

/** CAIP-2 chain id, e.g. `eip155:8453`. Resolve against `lib/chains.ts`. */
export type Caip2ChainId = string;

export interface AssetRef {
  readonly asset: string;
  readonly decimals: number;
  readonly chain: Caip2ChainId;
}

/**
 * Proof that the wallet owner authorised an action.
 *
 * Rheza cannot manufacture either field, which is what keeps the non-custodial
 * guarantee true at the type level: any provider call that moves user value
 * requires one of these, and it can only come from the client.
 */
export interface UserAuthorization {
  /** Short-lived token proving the user is present (e.g. a Privy user JWT). */
  readonly userToken?: string;
  /** Detached signature over the request (e.g. Privy authorization signature). */
  readonly signature?: string;
}

/** Every create call carries one so a retry cannot double-spend. */
export interface IdempotentRequest {
  readonly idempotencyKey: string;
}

// ─── Payment instructions ────────────────────────────────────────────────────

interface PaymentInstructionBase {
  /** After this, the instruction is dead and a new movement is required. */
  readonly expiresAt: Date | null;
}

/** Send an exact ERC-20 amount from the user's own wallet. */
export interface EvmErc20Instruction extends PaymentInstructionBase {
  readonly kind: 'evm_erc20';
  readonly chain: Caip2ChainId;
  readonly tokenAddress: string;
  readonly to: string;
  readonly amount: Money;
}

/**
 * Sign an EIP-2612 permit so the provider can pull the tokens (Avenia PERMIT).
 * The typed data is passed through verbatim for the wallet to sign.
 */
export interface Erc2612PermitInstruction extends PaymentInstructionBase {
  readonly kind: 'erc2612_permit';
  readonly chain: Caip2ChainId;
  readonly tokenAddress: string;
  readonly spender: string;
  readonly amount: Money;
  readonly deadline: Date;
  readonly typedData: Readonly<Record<string, unknown>>;
}

/** Transfer fiat to the given bank account. */
export interface BankTransferInstruction extends PaymentInstructionBase {
  readonly kind: 'bank_transfer';
  readonly amount: Money;
  readonly accountName: string | null;
  readonly accountNumber: string | null;
  readonly bankName: string | null;
  readonly routingNumber: string | null;
  readonly iban: string | null;
  readonly bic: string | null;
  readonly ifsc: string | null;
  readonly reference: string | null;
  /**
   * False for one-shot collection accounts such as Honeycoin's `virtualAccount`
   * and true for standing details such as a Privy/Bridge VBAN. The UI must not
   * present a temporary account as a reusable one.
   */
  readonly reusable: boolean;
}

/** Pay a PIX QR / copy-and-paste code (Avenia BRL). */
export interface PixInstruction extends PaymentInstructionBase {
  readonly kind: 'pix';
  readonly amount: Money;
  readonly brCode: string;
}

/** Pay by UPI (OnMeta INR), then report the UTR back. */
export interface UpiInstruction extends PaymentInstructionBase {
  readonly kind: 'upi';
  readonly amount: Money;
  readonly upiCode: string | null;
  readonly deepLinks: readonly { readonly name: string; readonly url: string }[];
  /** OnMeta will not progress the order until the UTR is submitted. */
  readonly requiresUtr: boolean;
}

/** Approve a push prompt on the handset (Honeycoin mobile money). */
export interface MobileMoneyInstruction extends PaymentInstructionBase {
  readonly kind: 'mobile_money';
  readonly amount: Money;
  readonly phoneNumber: string;
  readonly operator: string | null;
}

/** Complete the payment on a provider-hosted page. */
export interface HostedInstruction extends PaymentInstructionBase {
  readonly kind: 'hosted';
  readonly url: string;
}

export type PaymentInstruction =
  | EvmErc20Instruction
  | Erc2612PermitInstruction
  | BankTransferInstruction
  | PixInstruction
  | UpiInstruction
  | MobileMoneyInstruction
  | HostedInstruction;

// ─── Webhooks ────────────────────────────────────────────────────────────────

export interface WebhookRequest {
  /** Raw bytes exactly as received. Several providers sign the raw body. */
  readonly rawBody: string;
  readonly headers: Readonly<Record<string, string | string[] | undefined>>;
}

export interface WebhookVerification {
  readonly verified: boolean;
  /** Why verification failed, for the audit trail. Never returned to callers. */
  readonly reason?: string;
}

/** A movement update, already mapped onto Rheza's canonical status. */
export interface MovementEvent {
  readonly kind: 'movement';
  readonly ref: ProviderRef;
  /** Our reference echoed back, where the provider supports one. */
  readonly externalReference: string | null;
  readonly status: MovementStatus;
  readonly reason: MovementTransitionReason;
  readonly settledAmount: Money | null;
  readonly txHash: string | null;
  readonly refundTxHash: string | null;
  readonly failureReason: string | null;
}

export interface VerificationEvent {
  readonly kind: 'verification';
  readonly subject: ProviderRef;
  readonly subjectType: VerificationSubjectType;
  readonly status: VerificationStatus;
  readonly reason: VerificationTransitionReason;
  readonly capabilities: readonly MovementCapability[];
  /** Provider's own status string (e.g. Bridge `active`), not the Echo enum. */
  readonly providerStatus?: string;
}

/** Recognised but not actionable — recorded in the inbox and dropped. */
export interface UnhandledEvent {
  readonly kind: 'unhandled';
  readonly eventType: string;
}

export type ProviderEvent = MovementEvent | VerificationEvent | UnhandledEvent;

/** Providers that expose a stable per-event id let us dedupe exactly. */
export interface DedupableEvent {
  readonly externalEventId: string | null;
}

// ─── Quotes ──────────────────────────────────────────────────────────────────

export interface QuoteFee {
  readonly label: string;
  readonly amount: Money;
}

/**
 * A priced conversion with an explicit expiry.
 *
 * Windows are short and vary wildly — Avenia is 15 seconds, OnMeta refreshes
 * every 15 — so callers must re-quote at the point of confirmation rather than
 * reusing a quote fetched while the user was reading the screen.
 */
export interface ProviderQuote {
  readonly ref: ProviderRef;
  readonly direction: MovementDirection;
  readonly fiatAmount: Money;
  readonly cryptoAmount: Money;
  readonly rate: Rate;
  readonly fees: readonly QuoteFee[];
  readonly expiresAt: Date;
  /** Opaque provider token that must be replayed on create (e.g. Avenia `quoteToken`). */
  readonly providerToken: string | null;
}
