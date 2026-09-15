/**
 * Wallet custody and lookup.
 *
 * The wallet belongs to the user, not to Echo. This contract deliberately has
 * no `signTransaction` and no `sendTransaction` without a
 * {@link UserAuthorization}: the server can read wallets and prepare work, but
 * it cannot move value on its own.
 */
import type { Money } from '../../domain/money.js';
import type {
  AssetRef,
  Caip2ChainId,
  IdempotentRequest,
  ProviderId,
  ProviderRef,
  UserAuthorization,
} from './common.js';
import type { VerificationSubjectType } from '../../types/index.js';

export interface ProviderWallet {
  readonly ref: ProviderRef;
  readonly address: string;
  readonly chain: Caip2ChainId;
  /** The Rheza account id we set as the provider's external id. */
  readonly externalId: string | null;
  /** Provider's identifier for the owning user, e.g. a Privy DID. */
  readonly ownerSubjectId: string | null;
  readonly createdAt: Date;
}

export interface EnsureWalletInput extends IdempotentRequest {
  /** Rheza account id; becomes the provider external id so lookup is stable. */
  readonly accountId: string;
  /**
   * Provider id of the authenticated user who controls the wallet
   * (Privy DID). Distinct from the KYC/KYB entity.
   */
  readonly ownerSubjectId: string;
  /** Provider id of the verified subject the wallet is for. */
  readonly entityId: string;
  readonly entityType: VerificationSubjectType;
  readonly chain: Caip2ChainId;
}

export interface WalletBalance {
  readonly asset: AssetRef;
  readonly available: Money;
}

export interface WalletTransferInput extends IdempotentRequest {
  readonly walletRef: ProviderRef;
  readonly to: string;
  readonly amount: Money;
  readonly asset: AssetRef;
  readonly authorization: UserAuthorization;
}

export interface WalletTransferResult {
  readonly ref: ProviderRef;
  readonly txHash: string | null;
}

export interface WalletProvider {
  readonly provider: ProviderId;

  /** Idempotent: returns the existing wallet for the account or provisions one. */
  ensureWallet(input: EnsureWalletInput): Promise<ProviderWallet>;

  /** Lookup by the Rheza account id we registered as the external id. */
  getWalletByExternalId(externalId: string): Promise<ProviderWallet | null>;

  getWallet(ref: ProviderRef): Promise<ProviderWallet | null>;

  /**
   * Bind a verified subject to the wallet. Fiat rails refuse to serve a wallet
   * with no entity attached.
   */
  attachSubject(input: IdempotentRequest & {
    readonly walletRef: ProviderRef;
    readonly subject: ProviderRef;
    readonly subjectType: VerificationSubjectType;
  }): Promise<void>;

  listBalances(input: {
    readonly walletRef: ProviderRef;
    readonly assets: readonly AssetRef[];
  }): Promise<readonly WalletBalance[]>;

  /** Only ever callable with the owner's authorisation. */
  transfer(input: WalletTransferInput): Promise<WalletTransferResult>;
}
