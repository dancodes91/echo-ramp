import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';

import { config } from '../config/index.js';
import { getBankAggregatorAdapter } from '../adapters/index.js';
import { bankLinksRepo } from '../db/repositories/bank-links.repo.js';
import { sessionsRepo } from '../db/repositories/sessions.repo.js';
import { walletsRepo } from '../db/repositories/wallets.repo.js';
import { AppError } from '../errors/app.error.js';
import { auditService } from './audit.service.js';
import { accountService } from './account.service.js';
import { sessionStateMachine } from './session-state-machine.service.js';
import {
  BankLinkProvider,
  BankLinkStatus,
  SessionDirection,
  SessionState,
  UserBankLink,
} from '../types/index.js';

const TOKEN_ALGO = 'aes-256-gcm';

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
  async initiateLink(input: {
    userId: string;
    sessionId: string;
    provider: BankLinkProvider;
  }): Promise<{ linkId: string; linkToken: string; provider: BankLinkProvider }> {
    const session = await sessionsRepo.findById(input.sessionId);
    if (!session || session.userId !== input.userId) {
      throw new BankLinkError('session_not_found', 'Session not found', 404);
    }
    await accountService.requireActiveAccount(session.accountId);

    const adapter = getBankAggregatorAdapter(input.provider);
    const link = await bankLinksRepo.createPending({
      userId: input.userId,
      accountId: session.accountId,
      provider: input.provider,
    });

    const tokenResult = await adapter.createLinkToken(input.userId, session.corridor);
    return {
      linkId: link.id,
      linkToken: tokenResult.linkToken,
      provider: input.provider,
    };
  }

  async completeLink(input: {
    userId: string;
    linkId: string;
    publicToken: string;
    accountId?: string;
  }): Promise<UserBankLink> {
    const link = await bankLinksRepo.findById(input.linkId);
    if (!link || link.userId !== input.userId) {
      throw new BankLinkError('bank_link_not_found', 'Bank link not found', 404);
    }

    if (link.status === BankLinkStatus.Linked) {
      return link;
    }

    const adapter = getBankAggregatorAdapter(link.provider);
    const exchange = await adapter.exchangePublicToken(input.publicToken);
    const account =
      exchange.accounts.find((item) => item.id === input.accountId) ?? exchange.accounts[0];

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
        provider: updated.provider,
        institution_name: updated.institutionName,
        masked_account_number: updated.maskedAccountNumber,
      },
    });

    await this.advanceSessionsAfterBankLink(input.userId);
    return updated;
  }

  async listLinkedAccounts(accountId: string): Promise<UserBankLink[]> {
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
