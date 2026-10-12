import { AppError } from '../errors/app.error.js';
import { getPrivyWalletAdapter } from '../adapters/privy/privy-wallet.adapter.js';
import { chainTransactionsRepo } from '../db/repositories/chain-transactions.repo.js';
import { privyIdentitiesRepo } from '../db/repositories/privy-identities.repo.js';
import { providerConnectionsRepo } from '../db/repositories/provider-connections.repo.js';
import { isValidEvmAddress, normalizeEvmAddress } from '../lib/evm-address.js';
import { isProviderEnabled } from '../adapters/registry.js';
import { isStubMode } from '../lib/adapter-mode.js';
import { hasRpcUrl, isChainEnabled, primaryChain, requireChain } from '../lib/chains.js';
import { requireToken } from '../lib/tokens.js';
import { moneyFromDecimalString } from '../domain/money.js';
import {
  defaultAssetForChain,
  isEvmWalletChain,
  isSupportedWalletChain,
  normalizeWalletChain,
} from '../lib/wallet-chain.js';
import {
  auditActionForFunding,
  defaultFundingStatus,
  isFundingMethodAllowed,
  type WalletFundingDirection,
  type WalletFundingMethod,
  type WalletFundingStatus,
} from '../lib/wallet-funding.js';
import { isValidXrplClassicAddress } from '../lib/xrpl-address.js';
import { sessionsRepo } from '../db/repositories/sessions.repo.js';
import { walletsRepo } from '../db/repositories/wallets.repo.js';
import { walletActionsRepo } from '../db/repositories/wallet-actions.repo.js';
import { auditService } from './audit.service.js';
import { accountService } from './account.service.js';
import { accountCapabilityService } from './account-capability.service.js';
import { AccountCapability } from '../domain/account-eligibility.js';
import { sessionStateMachine } from './session-state-machine.service.js';
import { publishEvent } from '../queue/client.js';
import { QUEUE_NAMES } from '../queue/types.js';
import {
  AccountType,
  MovementCapability,
  ProviderConnectionStatus,
  SessionDirection,
  SessionState,
  UserWallet,
  VerificationSubjectType,
  MovementStatus,
  WalletActionKind,
} from '../types/index.js';

export interface RegisterWalletInput {
  userId: string;
  sessionId: string;
  address: string;
  chain: string;
  asset?: string;
  provider?: string | null;
  externalWalletId?: string | null;
}

export interface RegisterAccountWalletInput {
  userId: string;
  accountId: string;
  address: string;
  chain: string;
  asset?: string;
  provider?: string | null;
  externalWalletId?: string | null;
}

export interface RecordEvmTransferInput {
  userId: string;
  accountId: string;
  walletId: string;
  txHash: string;
  toAddress: string;
  amount: string;
  chain: string;
  asset?: string;
}

export interface RecordWalletFundingInput {
  userId: string;
  accountId: string;
  walletId: string;
  direction: WalletFundingDirection;
  method: WalletFundingMethod;
  chain: string;
  amount?: string;
  asset?: string;
  status?: WalletFundingStatus;
  providerStatus?: string;
}

export interface SynchronizePrivyWalletInput {
  userId: string;
  accountId: string;
  chain?: string;
}

export class WalletService {
  async listWallets(accountId: string): Promise<UserWallet[]> {
    return walletsRepo.findByAccountId(accountId);
  }

  async registerWallet(input: RegisterWalletInput): Promise<UserWallet> {
    const session = await sessionsRepo.findById(input.sessionId);
    if (!session || session.userId !== input.userId) {
      throw new WalletError('session_not_found', 'Session not found', 404);
    }
    await accountService.requireActiveAccount(session.accountId);

    const prepared = this.prepareWalletFields(input);
    const existing = await walletsRepo.findByAccountAndAddress(
      session.accountId,
      prepared.address,
      prepared.chain,
    );
    if (existing) {
      // W2W needs two distinct wallets. Re-posting the source address looks like
      // success to the client but does not add a destination — reject instead.
      if (session.direction === SessionDirection.WalletToWallet && !isEvmWalletChain(prepared.chain)) {
        const wallets = await walletsRepo.findByAccountId(session.accountId);
        if (wallets.length < 2) {
          throw new WalletError(
            'wallet_already_registered',
            'This wallet is already registered. Destination must be a different XRPL address.',
            422,
          );
        }
      }
      await this.unlockQuoteIfNeeded(session.id, session.state, session.direction, session.subStatus);
      return existing;
    }

    const asset =
      prepared.asset ??
      (session.direction === SessionDirection.OnRamp
        ? session.targetAsset
        : session.sourceAsset) ??
      defaultAssetForChain(prepared.chain);

    const wallet = await walletsRepo.create({
      userId: input.userId,
      accountId: session.accountId,
      address: prepared.address,
      chain: prepared.chain,
      asset,
      provider: prepared.provider,
      externalWalletId: prepared.externalWalletId,
    });

    await this.recordRegistered(input.userId, wallet, { session_id: session.id });
    await this.unlockQuoteIfNeeded(session.id, session.state, session.direction, session.subStatus);
    return wallet;
  }

  async registerWalletForAccount(input: RegisterAccountWalletInput): Promise<UserWallet> {
    await accountCapabilityService.assertAllowed({
      userId: input.userId,
      accountId: input.accountId,
      capability: AccountCapability.WalletTransfer,
    });

    const prepared = this.prepareWalletFields(input);
    const existing = await walletsRepo.findByAccountAndAddress(
      input.accountId,
      prepared.address,
      prepared.chain,
    );
    if (existing) {
      return existing;
    }

    const wallet = await walletsRepo.create({
      userId: input.userId,
      accountId: input.accountId,
      address: prepared.address,
      chain: prepared.chain,
      asset: prepared.asset ?? defaultAssetForChain(prepared.chain),
      provider: prepared.provider,
      externalWalletId: prepared.externalWalletId,
    });

    await this.recordRegistered(input.userId, wallet, { account_id: input.accountId });
    return wallet;
  }

  /**
   * Provision or persist the user's Privy embedded wallet.
   *
   * Echo calls Privy server-side so the write-once `external_id` can be the
   * Rheza account id. The wallet owner is the authenticated user's DID, not
   * Rheza's app key, so control stays with the user.
   */
  async synchronizePrivyWallet(input: SynchronizePrivyWalletInput): Promise<UserWallet> {
    await accountCapabilityService.assertAllowed({
      userId: input.userId,
      accountId: input.accountId,
      capability: AccountCapability.WalletTransfer,
    });
    const account = await accountService.requireAccount(input.accountId);

    if (!isStubMode() && !isProviderEnabled('privy')) {
      throw new WalletError('provider_disabled', 'Privy is not enabled for this deployment', 503);
    }

    const chain = input.chain ?? primaryChain().caip2;
    requireChain(chain);
    if (!isChainEnabled(chain)) {
      throw new WalletError('unsupported_chain', `${chain} is not enabled`, 422);
    }

    const identity = await privyIdentitiesRepo.findByUserId(input.userId);
    if (!identity) {
      throw new WalletError('privy_identity_missing', 'Privy identity is not linked', 409);
    }

    let entityId: string;
    let subjectType: VerificationSubjectType;
    if (account.type === AccountType.Personal) {
      entityId = identity.privyDid;
      subjectType = VerificationSubjectType.Individual;
    } else {
      const connection = await providerConnectionsRepo.find(input.accountId, 'privy', 'kyc');
      if (
        !connection?.externalRef ||
        connection.status !== ProviderConnectionStatus.Active
      ) {
        throw new WalletError(
          'privy_organization_missing',
          'Complete the Privy organization setup before creating a business wallet',
          409,
        );
      }
      entityId = connection.externalRef;
      subjectType = VerificationSubjectType.Business;
    }

    const adapter = getPrivyWalletAdapter();
    const providerWallet = await adapter.ensureWallet({
      accountId: input.accountId,
      ownerSubjectId: identity.privyDid,
      entityId,
      entityType: subjectType,
      chain,
      idempotencyKey: `wallet-${input.accountId}`,
    });

    if (providerWallet.externalId !== input.accountId) {
      throw new WalletError(
        'wallet_external_id_mismatch',
        'Privy wallet external ID does not match the Rheza account',
        409,
      );
    }
    if (providerWallet.ownerSubjectId && providerWallet.ownerSubjectId !== entityId) {
      throw new WalletError(
        'wallet_entity_mismatch',
        'Privy wallet is assigned to a different entity and cannot be reassigned',
        409,
      );
    }
    if (!providerWallet.ownerSubjectId) {
      await adapter.attachSubject({
        walletRef: providerWallet.ref,
        subject: { provider: 'privy', id: entityId },
        subjectType,
        idempotencyKey: `wallet-entity-${input.accountId}`,
      });
    }

    const token = requireToken(chain, 'USDC');
    const wallet = await walletsRepo.upsertPrivyWallet({
      userId: input.userId,
      accountId: input.accountId,
      address: normalizeEvmAddress(providerWallet.address),
      chain,
      asset: token.symbol,
      externalWalletId: providerWallet.ref.id,
      externalId: input.accountId,
      entityType: subjectType,
      entityId,
    });

    await this.recordRegistered(input.userId, wallet, {
      account_id: input.accountId,
      entity_type: subjectType,
    });
    return wallet;
  }

  async recordEvmTransfer(input: RecordEvmTransferInput) {
    await accountCapabilityService.assertAllowed({
      userId: input.userId,
      accountId: input.accountId,
      capability: AccountCapability.WalletTransfer,
    });

    const wallet = await walletsRepo.findById(input.walletId);
    if (!wallet || wallet.accountId !== input.accountId) {
      throw new WalletError('wallet_not_found', 'Wallet not found on this account', 404);
    }
    if (!isEvmWalletChain(wallet.chain)) {
      throw new WalletError('unsupported_chain', 'EVM transfer audit requires an EVM wallet', 422);
    }

    const chain = normalizeWalletChain(input.chain);
    if (!isSupportedWalletChain(chain) || !isEvmWalletChain(chain)) {
      throw new WalletError('unsupported_chain', `Chain ${input.chain} is not a supported EVM chain`, 422);
    }
    if (!isValidEvmAddress(input.toAddress)) {
      throw new WalletError('invalid_address', 'Invalid EVM destination address', 422);
    }

    const canonicalChain = chain.toLowerCase();
    if (!isStubMode() && !isChainEnabled(canonicalChain)) {
      throw new WalletError('unsupported_chain', `${canonicalChain} is not enabled`, 422);
    }
    const token = requireToken(canonicalChain, input.asset ?? wallet.asset);
    const amount = moneyFromDecimalString(input.amount, token.decimals, token.symbol);
    if (amount.base <= 0n) {
      throw new WalletError('invalid_amount', 'Transfer amount must be greater than zero', 422);
    }
    const transaction = await chainTransactionsRepo.create({
      accountId: input.accountId,
      initiatedBy: input.userId,
      chain: canonicalChain,
      txHash: input.txHash,
      direction: 'out',
      fromAddress: wallet.address,
      toAddress: normalizeEvmAddress(input.toAddress),
      tokenAddress: token.address,
      amount,
      requiredConfirmations: requireChain(canonicalChain).confirmations,
    });

    await auditService.record({
      actorType: 'user',
      actorId: input.userId,
      action: 'wallet.evm_transfer_submitted',
      resourceType: 'wallet',
      resourceId: wallet.id,
      changes: {
        account_id: input.accountId,
        chain,
        asset: input.asset ?? wallet.asset,
        amount: input.amount,
        to_address: normalizeEvmAddress(input.toAddress),
        tx_hash: input.txHash,
        chain_transaction_id: transaction.id,
      },
    });

    // Stub environments may intentionally have no chain RPC. Persist the watch
    // but never invent a receipt; production startup already requires the RPC.
    if (hasRpcUrl(canonicalChain)) {
      await publishEvent(
        QUEUE_NAMES.EVM_CONFIRM,
        { chainTransactionId: transaction.id, attempt: 1 },
        { jobId: `evm-confirm:${transaction.id}:1` },
      );
    }
    return transaction;
  }

  async recordWalletFunding(input: RecordWalletFundingInput): Promise<void> {
    await accountCapabilityService.assertProviderMovement({
      userId: input.userId,
      accountId: input.accountId,
      provider: 'privy',
      capability:
        input.direction === 'on_ramp'
          ? MovementCapability.FiatIn
          : MovementCapability.FiatOut,
    });

    const wallet = await walletsRepo.findById(input.walletId);
    if (!wallet || wallet.accountId !== input.accountId) {
      throw new WalletError('wallet_not_found', 'Wallet not found on this account', 404);
    }
    if (!isEvmWalletChain(wallet.chain)) {
      throw new WalletError('unsupported_chain', 'Funding audit requires an EVM wallet', 422);
    }
    if (!isFundingMethodAllowed(input.direction, input.method)) {
      throw new WalletError(
        'unsupported_funding_method',
        `Method ${input.method} is not valid for ${input.direction}`,
        422,
      );
    }
    if (input.direction === 'off_ramp' && !input.amount) {
      throw new WalletError('invalid_amount', 'Cash out requires an amount', 422);
    }

    const chain = normalizeWalletChain(input.chain);
    if (!isSupportedWalletChain(chain) || !isEvmWalletChain(chain)) {
      throw new WalletError('unsupported_chain', `Chain ${input.chain} is not a supported EVM chain`, 422);
    }

    const status = defaultFundingStatus(input.direction, input.status);
    const movementStatus =
      status === 'confirmed'
        ? MovementStatus.Confirmed
        : status === 'submitted'
          ? MovementStatus.Submitted
          : MovementStatus.Pending;
    const asset = input.asset ?? wallet.asset;
    const amount = input.amount ? moneyFromDecimalString(input.amount, 6, asset) : null;

    await walletActionsRepo.create({
      accountId: input.accountId,
      userId: input.userId,
      walletId: wallet.id,
      provider: 'privy',
      kind:
        input.direction === 'on_ramp' ? WalletActionKind.FiatDeposit : WalletActionKind.FiatPayout,
      chain,
      amount,
      status: movementStatus,
      providerStatus: input.providerStatus ?? status,
      metadata: {
        method: input.method,
        funding_status: status,
        source: 'privy_sdk',
      },
    });

    await auditService.record({
      actorType: 'user',
      actorId: input.userId,
      action: auditActionForFunding(input.direction),
      resourceType: 'wallet',
      resourceId: wallet.id,
      changes: {
        account_id: input.accountId,
        direction: input.direction,
        method: input.method,
        chain,
        asset: input.asset ?? wallet.asset,
        amount: input.amount ?? null,
        status,
        provider_status: input.providerStatus ?? null,
        address: wallet.address,
        fee_band: 'interim_privy_bridge_stripe',
      },
    });
  }

  async getPrimaryWallet(accountId: string): Promise<UserWallet | null> {
    return walletsRepo.findPrimaryByAccountId(accountId);
  }

  private prepareWalletFields(input: {
    address: string;
    chain: string;
    asset?: string;
    provider?: string | null;
    externalWalletId?: string | null;
  }): {
    address: string;
    chain: string;
    asset?: string;
    provider: string | null;
    externalWalletId: string | null;
  } {
    const chain = normalizeWalletChain(input.chain);
    if (!isSupportedWalletChain(chain)) {
      throw new WalletError('unsupported_chain', `Chain ${input.chain} is not supported in v1`, 422);
    }

    const address = this.normalizeAddress(chain, input.address);
    return {
      address,
      chain,
      asset: input.asset,
      provider: input.provider ?? null,
      externalWalletId: input.externalWalletId ?? null,
    };
  }

  private normalizeAddress(chain: string, raw: string): string {
    const address = raw.trim();
    if (isEvmWalletChain(chain)) {
      if (!isValidEvmAddress(address)) {
        throw new WalletError('invalid_address', 'Invalid EVM wallet address', 422);
      }
      return normalizeEvmAddress(address);
    }
    if (!isValidXrplClassicAddress(address)) {
      throw new WalletError('invalid_address', 'Invalid XRPL wallet address', 422);
    }
    return address;
  }

  private async recordRegistered(
    userId: string,
    wallet: UserWallet,
    extra: Record<string, unknown>,
  ): Promise<void> {
    await auditService.record({
      actorType: 'user',
      actorId: userId,
      action: 'wallet.registered',
      resourceType: 'wallet',
      resourceId: wallet.id,
      changes: {
        ...extra,
        chain: wallet.chain,
        asset: wallet.asset,
        address: wallet.address,
        provider: wallet.provider,
      },
    });
  }

  private async unlockQuoteIfNeeded(
    sessionId: string,
    state: SessionState,
    direction: SessionDirection,
    subStatus: { wallet?: string },
  ): Promise<void> {
    const waitingForWallet =
      state === SessionState.Onboarding && subStatus.wallet === 'required';
    if (!waitingForWallet) {
      return;
    }

    const needsWallet =
      direction === SessionDirection.OffRamp ||
      direction === SessionDirection.OnRamp ||
      direction === SessionDirection.WalletToWallet;

    if (!needsWallet) {
      return;
    }

    try {
      await sessionStateMachine.transition(sessionId, SessionState.QuotePending, 'wallet_registered', {
        subStatus: { wallet: 'registered' },
        mergeSubStatus: true,
      });
    } catch (err) {
      if (err instanceof AppError && err.code === 'invalid_transition') {
        return;
      }
      throw err;
    }
  }
}

export class WalletError extends AppError {
  constructor(code: string, message: string, statusCode: number, details?: Record<string, unknown>) {
    super(code, message, statusCode, undefined, details);
    this.name = 'WalletError';
  }
}

export const walletService = new WalletService();
