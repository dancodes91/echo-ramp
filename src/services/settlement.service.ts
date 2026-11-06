import { AppError } from '../errors/app.error.js';
import { accountsRepo } from '../db/repositories/accounts.repo.js';
import { sessionsRepo } from '../db/repositories/sessions.repo.js';
import { AccountAccessRole } from '../types/index.js';
import {
  parseSettlementConfig,
  readStoredSettlement,
  settlementEquals,
  toPublicSettlementView,
  toStoredSettlement,
  type SettlementConfig,
  type SettlementInput,
  type SettlementPublicView,
} from '../domain/settlement.js';
import { accountService } from './account.service.js';
import { businessStandingService } from './business-standing.service.js';
import { auditService } from './audit.service.js';
import { accountCapabilityService } from './account-capability.service.js';
import { AccountCapability } from '../domain/account-eligibility.js';

export class SettlementError extends AppError {
  constructor(code: string, message: string, statusCode: number, details?: Record<string, unknown>) {
    super(code, message, statusCode, undefined, details);
    this.name = 'SettlementError';
  }
}

export class SettlementService {
  async getView(input: {
    userId: string;
    accountId: string;
    sessionId?: string;
  }): Promise<SettlementPublicView> {
    await accountService.requireAccess(input.userId, input.accountId, AccountAccessRole.Viewer);
    const resolved = await this.resolveStored(input.accountId, input.sessionId);
    return toPublicSettlementView(resolved.config, resolved.source);
  }

  async resolveStored(
    accountId: string,
    sessionId?: string,
  ): Promise<{ config: SettlementConfig | null; source: SettlementPublicView['source'] }> {
    if (sessionId) {
      const session = await sessionsRepo.findById(sessionId);
      if (session) {
        const fromSession = readStoredSettlement(session.metadata.settlement);
        if (fromSession) {
          return { config: fromSession, source: 'session' };
        }
      }
    }
    const account = await accountsRepo.findById(accountId);
    const fromAccount = readStoredSettlement(account?.settlement ?? null);
    if (fromAccount) {
      return { config: fromAccount, source: 'account' };
    }
    return { config: null, source: 'none' };
  }

  /**
   * First-party (platform JWT) bind. Session JWTs cannot create or change a
   * partner-owned destination — the session row already won at create time.
   */
  async bindForPlatform(input: {
    userId: string;
    accountId: string;
    body: SettlementInput;
  }): Promise<SettlementPublicView> {
    await businessStandingService.requireBusinessMovement(input.accountId);
    await accountCapabilityService.assertAllowed({
      userId: input.userId,
      accountId: input.accountId,
      capability: AccountCapability.MoveMoney,
    });
    const next = parseSettlementConfig(input.body);
    const account = await accountsRepo.findById(input.accountId);
    if (!account) {
      throw new SettlementError('account_not_found', 'Account not found', 404);
    }
    const existing = readStoredSettlement(account.settlement);
    if (existing) {
      if (settlementEquals(existing, next)) {
        return toPublicSettlementView(existing, 'account');
      }
      throw new SettlementError(
        'settlement_locked',
        'Settlement destination is already set for this account and cannot be changed from the widget',
        409,
        { destination_address: existing.destinationAddress },
      );
    }
    await accountsRepo.updateSettlement(input.accountId, toStoredSettlement(next));
    await auditService.record({
      actorType: 'user',
      actorId: input.userId,
      action: 'settlement.bound',
      resourceType: 'account',
      resourceId: input.accountId,
      changes: {
        on_ramp_mode: next.onRampMode,
        destination_address: next.destinationAddress,
      },
    });
    return toPublicSettlementView(next, 'account');
  }

  /**
   * Session JWT: the host session is source of truth. Identical body is a no-op;
   * any other attempt is rejected so the iframe cannot retarget funds.
   */
  async assertSessionUnchanged(input: {
    sessionId: string;
    body: SettlementInput;
  }): Promise<SettlementPublicView> {
    const session = await sessionsRepo.findById(input.sessionId);
    if (!session) {
      throw new SettlementError('session_not_found', 'Session not found', 404);
    }
    const existing = readStoredSettlement(session.metadata.settlement);
    if (!existing) {
      throw new SettlementError(
        'settlement_host_owned',
        'Partner embeds set settlement on session create; the widget cannot add a destination',
        403,
      );
    }
    const proposed = parseSettlementConfig(input.body);
    if (!settlementEquals(existing, proposed)) {
      throw new SettlementError(
        'settlement_mismatch',
        'Settlement destination does not match the host session',
        409,
      );
    }
    return toPublicSettlementView(existing, 'session');
  }
}

export const settlementService = new SettlementService();
