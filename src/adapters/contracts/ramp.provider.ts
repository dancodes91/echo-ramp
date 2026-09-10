/**
 * Fiat in and fiat out.
 *
 * One contract for every corridor: Privy/Bridge, Honeycoin, Avenia and OnMeta
 * differ enormously in mechanics, and all of that difference is absorbed by the
 * {@link PaymentInstruction} union rather than leaking into the rail engine.
 *
 * The client always picks the rail explicitly. Nothing here routes.
 */
import type { Money } from '../../domain/money.js';
import type {
  AssetRef,
  IdempotentRequest,
  PaymentInstruction,
  ProviderEvent,
  ProviderId,
  ProviderQuote,
  ProviderRef,
  UserAuthorization,
  WebhookRequest,
  WebhookVerification,
} from './common.js';
import type { MovementDirection, MovementStatus } from '../../types/index.js';

export interface RampQuoteInput {
  readonly direction: MovementDirection;
  readonly fiatCurrency: string;
  readonly crypto: AssetRef;
  /**
   * Exactly one side is fixed. Providers quote in one direction only, so the
   * adapter is responsible for rejecting the combination it cannot price.
   */
  readonly fiatAmount?: Money;
  readonly cryptoAmount?: Money;
  /** ISO 3166-1 alpha-3 of the payer or payee, where the rail is country-scoped. */
  readonly countryCode?: string;
  /** Rail-level method, e.g. mobile money vs bank, when the provider offers both. */
  readonly method?: string;
  /** The verified subject, where the provider prices per subject. */
  readonly subject?: ProviderRef;
}

export interface RampMovementInput extends IdempotentRequest {
  readonly quote: ProviderQuote;
  readonly direction: MovementDirection;
  readonly subject: ProviderRef;
  /** Where crypto is delivered on a fiat-to-crypto move. */
  readonly destinationAddress?: string;
  /** Where fiat is delivered on a crypto-to-fiat move. */
  readonly destinationBankAccount?: ProviderRef;
  /** Address the provider refunds to if the move cannot complete. */
  readonly refundAddress?: string;
  /** Our own id, echoed back on webhooks so we can correlate without polling. */
  readonly externalReference: string;
  /** Required whenever the user's wallet is the source of funds. */
  readonly authorization?: UserAuthorization;
}

export interface RampMovement {
  readonly ref: ProviderRef;
  readonly externalReference: string | null;
  readonly direction: MovementDirection;
  readonly status: MovementStatus;
  readonly fiatAmount: Money;
  readonly cryptoAmount: Money;
  /** What actually landed. Below the quoted amount on a partial delivery. */
  readonly settledAmount: Money | null;
  /** What the user must do next, or null when nothing is outstanding. */
  readonly instruction: PaymentInstruction | null;
  readonly txHash: string | null;
  readonly refundTxHash: string | null;
  readonly failureReason: string | null;
  readonly expiresAt: Date | null;
  /**
   * The provider's own status string, for support and audit only. Never
   * persisted as the authoritative state.
   */
  readonly providerStatus: string;
}

export interface RampProvider {
  readonly provider: ProviderId;

  quote(input: RampQuoteInput): Promise<ProviderQuote>;

  createMovement(input: RampMovementInput): Promise<RampMovement>;

  getMovement(ref: ProviderRef): Promise<RampMovement>;

  /**
   * Tell the provider about the user's on-chain send, where it will not
   * progress without it (OnMeta needs the tx hash, and the UTR for UPI).
   */
  attachUserPayment?(input: {
    readonly ref: ProviderRef;
    readonly txHash?: string;
    readonly paymentReference?: string;
  }): Promise<RampMovement>;

  cancelMovement?(ref: ProviderRef): Promise<RampMovement>;

  verifyWebhook(input: WebhookRequest): WebhookVerification | Promise<WebhookVerification>;

  parseWebhook(input: WebhookRequest): ProviderEvent;
}
