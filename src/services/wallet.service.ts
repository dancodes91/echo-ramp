import { AppError } from '../errors/app.error.js';
import { isValidEvmAddress, normalizeEvmAddress } from '../lib/evm-address.js';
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
import { auditService } from './audit.service.js';
import { accountService } from './account.service.js';
import { sessionStateMachine } from './session-state-machine.service.js';
import { AccountAccessRole, SessionDirection, SessionState, UserWallet } from '../types/index.js';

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
    await accountService.requireAccess(input.userId, input.accountId, AccountAccessRole.Admin);
    await accountService.requireActiveAccount(input.accountId);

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

  async recordEvmTransfer(input: RecordEvmTransferInput): Promise<void> {
    await accountService.requireAccess(input.userId, input.accountId, AccountAccessRole.Admin);
    await accountService.requireActiveAccount(input.accountId);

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
      },
    });
  }

  async recordWalletFunding(input: RecordWalletFundingInput): Promise<void> {
    await accountService.requireAccess(input.userId, input.accountId, AccountAccessRole.Admin);
    await accountService.requireActiveAccount(input.accountId);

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
