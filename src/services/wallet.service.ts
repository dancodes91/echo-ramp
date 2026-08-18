import { AppError } from '../errors/app.error.js';
import { isValidXrplClassicAddress } from '../lib/xrpl-address.js';
import { sessionsRepo } from '../db/repositories/sessions.repo.js';
import { walletsRepo } from '../db/repositories/wallets.repo.js';
import { auditService } from './audit.service.js';
import { accountService } from './account.service.js';
import { sessionStateMachine } from './session-state-machine.service.js';
import { SessionDirection, SessionState, UserWallet } from '../types/index.js';

export interface RegisterWalletInput {
  userId: string;
  sessionId: string;
  address: string;
  chain: string;
  asset?: string;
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

    const chain = input.chain.toUpperCase();
    if (chain !== 'XRPL') {
      throw new WalletError('unsupported_chain', `Chain ${chain} is not supported in v1`, 422);
    }

    if (!isValidXrplClassicAddress(input.address)) {
      throw new WalletError('invalid_address', 'Invalid XRPL wallet address', 422);
    }

    const existing = await walletsRepo.findByAccountAndAddress(
      session.accountId,
      input.address,
      chain,
    );
    if (existing) {
      // W2W needs two distinct wallets. Re-posting the source address looks like
      // success to the client but does not add a destination — reject instead.
      if (session.direction === SessionDirection.WalletToWallet) {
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
      input.asset ??
      (session.direction === SessionDirection.OnRamp
        ? session.targetAsset
        : session.sourceAsset);

    const wallet = await walletsRepo.create({
      userId: input.userId,
      accountId: session.accountId,
      address: input.address,
      chain,
      asset,
    });

    await auditService.record({
      actorType: 'user',
      actorId: input.userId,
      action: 'wallet.registered',
      resourceType: 'wallet',
      resourceId: wallet.id,
      changes: {
        session_id: session.id,
        chain: wallet.chain,
        asset: wallet.asset,
        address: wallet.address,
      },
    });

    await this.unlockQuoteIfNeeded(session.id, session.state, session.direction, session.subStatus);
    return wallet;
  }

  async getPrimaryWallet(accountId: string): Promise<UserWallet | null> {
    return walletsRepo.findPrimaryByAccountId(accountId);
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
