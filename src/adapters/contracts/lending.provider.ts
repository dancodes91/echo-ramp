/**
 * Yield on idle balances, held in the user's own wallet.
 *
 * Rheza never pools funds and never takes a deposit: a position belongs to the
 * wallet that opened it, and every move needs the owner's authorisation.
 * Displayed yield is always the provider's number, marked with when it was read.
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

export interface LendingVault {
  readonly ref: ProviderRef;
  /** Underlying protocol, e.g. `aave`, `morpho`, `veda`. */
  readonly protocol: string;
  readonly name: string;
  readonly asset: AssetRef;
  /** Annualised yield in basis points, as reported by the provider. */
  readonly apyBps: number | null;
  readonly apyObservedAt: Date;
  readonly minimumDeposit: Money | null;
  /** USD liquidity available to withdraw, when the provider reports it. */
  readonly availableLiquidityUsd: string | null;
  /** Whether a withdrawal settles immediately or queues. */
  readonly withdrawalDelaySeconds: number | null;
}

export interface LendingPosition {
  readonly vault: ProviderRef;
  readonly walletRef: ProviderRef;
  readonly principal: Money;
  /** Current redeemable value, principal plus accrued yield. */
  readonly balance: Money;
  readonly claimableIncentives: readonly Money[];
  readonly observedAt: Date;
}

export interface LendingActionInput extends IdempotentRequest {
  readonly walletRef: ProviderRef;
  readonly vault: ProviderRef;
  readonly amount: Money;
  readonly authorization: UserAuthorization;
}

export interface LendingAction {
  readonly ref: ProviderRef;
  readonly status: MovementStatus;
  readonly amount: Money;
  readonly txHash: string | null;
  readonly failureReason: string | null;
  /** Set when a withdrawal has to queue before it can be claimed. */
  readonly availableAt: Date | null;
  readonly providerStatus: string;
}

export interface LendingProvider {
  readonly provider: ProviderId;

  listVaults(input: { readonly asset?: AssetRef }): Promise<readonly LendingVault[]>;

  getPosition(input: {
    readonly walletRef: ProviderRef;
    readonly vault: ProviderRef;
  }): Promise<LendingPosition | null>;

  listPositions(input: { readonly walletRef: ProviderRef }): Promise<readonly LendingPosition[]>;

  deposit(input: LendingActionInput): Promise<LendingAction>;

  withdraw(input: LendingActionInput): Promise<LendingAction>;

  claimIncentives?(input: {
    readonly walletRef: ProviderRef;
    readonly vault: ProviderRef;
    readonly authorization: UserAuthorization;
  }): Promise<LendingAction>;

  getAction(ref: ProviderRef): Promise<LendingAction>;
}
