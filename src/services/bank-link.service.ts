import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';

import { config } from '../config/index.js';
import { getBankAggregatorAdapter } from '../adapters/index.js';
import { bankLinksRepo } from '../db/repositories/bank-links.repo.js';
import { sessionsRepo } from '../db/repositories/sessions.repo.js';
import { walletsRepo } from '../db/repositories/wallets.repo.js';
import { AppError } from '../errors/app.error.js';
import { auditService } from './audit.service.js';
import { accountService } from './account.service.js';
import { accountCapabilityService } from './account-capability.service.js';
import { AccountCapability } from '../domain/account-eligibility.js';
import { sessionStateMachine } from './session-state-machine.service.js';
import {
  AccountAccessRole,
  BankLinkProvider,
  BankLinkStatus,
  SessionDirection,
  SessionState,
  UserBankLink,
} from '../types/index.js';

const TOKEN_ALGO = 'aes-256-gcm';

/** Corridor used for the aggregator link token when there is no ramp session to read it from. */
const PROVIDER_CORRIDOR: Record<BankLinkProvider, string> = {
  [BankLinkProvider.PlaidUs]: 'US',
  [BankLinkProvider.TruelayerUk]: 'GB',
  [BankLinkProvider.TinkEu]: 'EU',
  [BankLinkProvider.VoltUk]: 'GB',
};

function tokenKey(): Buffer {
  return createHash('sha256').update(config.HMAC_SECRET_SALT).digest();
}

function encryptToken(plain: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv(TOKEN_ALGO, tokenKey(), iv);
  const encrypted = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([iv, tag, encrypted]).toString('base64');
}

function decryptToken(encoded: string): string {
  const buf = Buffer.from(encoded, 'base64');
  const iv = buf.subarray(0, 12);
  const tag = buf.subarray(12, 28);
  const encrypted = buf.subarray(28);
  const decipher = createDecipheriv(TOKEN_ALGO, tokenKey(), iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(encrypted), decipher.final()]).toString('utf8');
}

export class BankLinkService {
  /**
   * Start linking a bank to an account.
   *
   * `sessionId` is present for the integrator ramp flow and absent for a
   * platform (Privy) login; both act on the caller's authenticated account.
   */
  async initiateLink(input: {
    userId: string;
    accountId: string;
    sessionId?: string;
    provider: BankLinkProvider;
  }): Promise<{ linkId: string; linkToken: string; provider: BankLinkProvider }> {
    let corridor: string;
    if (input.sessionId) {
      corridor = await this.requireSessionCorridor(input.userId, input.accountId, input.sessionId);
    } else {
      await this.requireAccountLinkAccess(input.userId, input.accountId);
      corridor = PROVIDER_CORRIDOR[input.provider];
    }

    const adapter = getBankAggregatorAdapter(input.provider);
    const link = await bankLinksRepo.createPending({
      userId: input.userId,
      accountId: input.accountId,
      provider: input.provider,
    });

    const tokenResult = await adapter.createLinkToken(input.userId, corridor);
    return {
      linkId: link.id,
      linkToken: tokenResult.linkToken,
      provider: input.provider,
    };
  }

  async completeLink(input: {
    userId: string;
    accountId: string;
    sessionId?: string;
    linkId: string;
    publicToken: string;
    providerAccountId?: string;
  }): Promise<UserBankLink> {
    const link = await bankLinksRepo.findById(input.linkId);
    if (!link || link.userId !== input.userId || link.accountId !== input.accountId) {
      throw new BankLinkError('bank_link_not_found', 'Bank link not found', 404);
    }

    if (link.status === BankLinkStatus.Linked) {
      return link;
    }

    if (!input.sessionId) {
      await this.requireAccountLinkAccess(input.userId, link.accountId);
    }

    const adapter = getBankAggregatorAdapter(link.provider);
    const exchange = await adapter.exchangePublicToken(input.publicToken);
    const account =
      exchange.accounts.find((item) => item.id === input.providerAccountId) ?? exchange.accounts[0];

    if (!account) {
      throw new BankLinkError('no_accounts', 'No bank accounts returned by provider', 422);
    }

    const updated = await bankLinksRepo.markLinked(link.id, {
      providerTokenEncrypted: encryptToken(exchange.accessToken),
      providerItemId: exchange.itemId,
      providerAccountId: account.id,
      maskedAccountNumber: `****${account.mask}`,
      institutionName: account.institutionName ?? account.name,
    });

    await auditService.record({
      actorType: 'user',
      actorId: input.userId,
      action: 'bank_link.completed',
      resourceType: 'bank_link',
      resourceId: updated.id,
      changes: {
        account_id: updated.accountId,
        provider: updated.provider,
        institution_name: updated.institutionName,
        masked_account_number: updated.maskedAccountNumber,
      },
    });

    await this.advanceSessionsAfterBankLink(input.userId);
    return updated;
  }

  async listLinkedAccounts(userId: string, accountId: string): Promise<UserBankLink[]> {
    await accountService.requireAccess(userId, accountId, AccountAccessRole.Viewer);
    return bankLinksRepo.findByAccountId(accountId, BankLinkStatus.Linked);
  }

  async getPrimaryLinkedAccount(accountId: string): Promise<UserBankLink | null> {
    return bankLinksRepo.findPrimaryLinkedByAccountId(accountId);
  }

  getDecryptedAccessToken(link: UserBankLink): string {
    if (!link.providerTokenEncrypted) {
      throw new BankLinkError('token_missing', 'Bank link has no stored access token', 422);
    }
    return decryptToken(link.providerTokenEncrypted);
  }

  private async requireSessionCorridor(
    userId: string,
    accountId: string,
    sessionId: string,
  ): Promise<string> {
    const session = await sessionsRepo.findById(sessionId);
    if (!session || session.userId !== userId || session.accountId !== accountId) {
      throw new BankLinkError('session_not_found', 'Session not found', 404);
    }
    await accountService.requireActiveAccount(session.accountId);
    return session.corridor;
  }

  /** A payout bank can receive the account's money, so linking needs a money-moving role. */
  private async requireAccountLinkAccess(userId: string, accountId: string): Promise<void> {
    await accountCapabilityService.assertAllowed({
      userId,
      accountId,
      capability: AccountCapability.SetupFiatProvider,
    });
  }

  private async advanceSessionsAfterBankLink(userId: string): Promise<void> {
    const sessions = await sessionsRepo.findActiveByUserId(userId);

    for (const session of sessions) {
      const waitingForBank =
        session.state === SessionState.Onboarding && session.subStatus.bank_link === 'required';
      if (!waitingForBank) {
        continue;
      }

      const hasWallet = (await walletsRepo.findByAccountId(session.accountId)).length > 0;

      try {
        if (session.direction === SessionDirection.OnRamp && hasWallet) {
          await sessionStateMachine.transition(session.id, SessionState.QuotePending, 'bank_link_completed', {
            subStatus: { bank_link: 'linked', wallet: 'registered' },
            mergeSubStatus: true,
          });
        } else {
          await sessionStateMachine.transition(session.id, SessionState.Onboarding, 'bank_link_completed', {
            subStatus: { bank_link: 'linked', wallet: 'required' },
            mergeSubStatus: true,
          });
        }
      } catch {
        // Another session may not be eligible; continue
      }
    }
  }
}

export class BankLinkError extends AppError {
  constructor(code: string, message: string, statusCode: number, details?: Record<string, unknown>) {
    super(code, message, statusCode, undefined, details);
    this.name = 'BankLinkError';
  }
}

export const bankLinkService = new BankLinkService();
