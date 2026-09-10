/**
 * Crypto-to-crypto conversion inside the user's own wallet.
 *
 * Slippage is an explicit input, never a hidden default, and execution needs
 * the owner's authorisation.
 */
import type { Money } from '../../domain/money.js';
import type {
  AssetRef,
  IdempotentRequest,
  ProviderId,
  ProviderRef,
  UserAuthorization,
} from './common.js';
import type { MovementStatus } from '../../types/index.js';

export interface SwapQuoteInput {
  readonly walletRef: ProviderRef;
  readonly from: AssetRef;
  readonly to: AssetRef;
  /** Exactly one side is fixed. */
  readonly fromAmount?: Money;
  readonly toAmount?: Money;
  /** Required. The caller decides the tolerance; the adapter does not guess. */
  readonly slippageBps: number;
}

export interface SwapQuote {
  readonly ref: ProviderRef;
  readonly fromAmount: Money;
  readonly toAmount: Money;
  /** Worst case the user can receive at the given slippage. */
  readonly minimumReceived: Money;
  readonly feeAmount: Money | null;
  readonly expiresAt: Date | null;
  /** Opaque token to replay on execute, where the provider requires one. */
  readonly providerToken: string | null;
}

export interface SwapExecuteInput extends IdempotentRequest {
  readonly walletRef: ProviderRef;
  readonly quote: SwapQuote;
  readonly authorization: UserAuthorization;
}

export interface SwapExecution {
  readonly ref: ProviderRef;
  readonly status: MovementStatus;
  readonly fromAmount: Money;
  /** Actual output once known; the quote is only an estimate until confirmed. */
  readonly toAmount: Money | null;
  readonly txHash: string | null;
  readonly failureReason: string | null;
  readonly providerStatus: string;
}

export interface SwapProvider {
  readonly provider: ProviderId;

  quoteSwap(input: SwapQuoteInput): Promise<SwapQuote>;

  executeSwap(input: SwapExecuteInput): Promise<SwapExecution>;

  getSwap(ref: ProviderRef): Promise<SwapExecution>;
}
