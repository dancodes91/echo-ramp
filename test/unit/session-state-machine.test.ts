import { describe, expect, it } from 'vitest';

import {
  allowedTargets,
  assertCanTransition,
  mergeSubStatus,
  TransitionContext,
} from '../../src/domain/session-state-machine.js';
import { SessionStateError } from '../../src/errors/session-state.error.js';
import { EchoSession, SessionDirection, SessionState } from '../../src/types/index.js';

function makeSession(overrides: Partial<EchoSession> = {}): EchoSession {
  const now = new Date();
  return {
    id: 'sess-test',
    integratorId: 'int-test',
    userId: 'user-test',
    accountId: 'acc-test',
    direction: SessionDirection.OffRamp,
    sourceAsset: 'RLUSD',
    targetAsset: 'USD',
    amountNumeric: '25000.00',
    amountCurrency: 'USD',
    state: SessionState.KycPending,
    subStatus: {},
    corridor: 'US',
    metadata: {},
    idempotencyKey: '00000000-0000-4000-8000-000000000001',
    clientTokenVersion: 1,
    expiresAt: new Date(now.getTime() + 86_400_000),
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

function makeContext(
  session: EchoSession,
  flags: Partial<Omit<TransitionContext, 'session'>> = {},
): TransitionContext {
  return {
    session,
    kycApproved: false,
    complianceSubmissionApproved: false,
    namedAccountActive: false,
    hasWallet: false,
    hasBankLink: false,
    paymentAuthCompleted: false,
    ...flags,
  };
}

describe('session-state-machine', () => {
  describe('allowedTargets', () => {
    it('returns kyc_approved from kyc_pending', () => {
      const targets = allowedTargets(SessionState.KycPending);
      expect(targets).toContain(SessionState.KycApproved);
      expect(targets).toContain(SessionState.Failed);
    });

    it('adds quote targets when relax guards enabled', () => {
      const strict = allowedTargets(SessionState.KycPending, false);
      const relaxed = allowedTargets(SessionState.KycPending, true);
      expect(strict).not.toContain(SessionState.QuoteReceived);
      expect(relaxed).toContain(SessionState.QuotePending);
      expect(relaxed).toContain(SessionState.QuoteReceived);
    });

    it('returns empty for terminal states', () => {
      expect(allowedTargets(SessionState.Completed)).toEqual([]);
      expect(allowedTargets(SessionState.Failed)).toEqual([]);
      expect(allowedTargets(SessionState.Cancelled)).toEqual([]);
    });
  });

  describe('mergeSubStatus', () => {
    it('merges patch into current by default', () => {
      expect(
        mergeSubStatus({ compliance_handoff: 'pending' }, { named_account: 'pending' }, true),
      ).toEqual({ compliance_handoff: 'pending', named_account: 'pending' });
    });

    it('replaces when merge is false', () => {
      expect(
        mergeSubStatus({ compliance_handoff: 'pending' }, { named_account: 'pending' }, false),
      ).toEqual({ named_account: 'pending' });
    });
  });

  describe('assertCanTransition — happy path off-ramp', () => {
    it('walks kyc_pending through funding_pending with onboarding sub_status', () => {
      let session = makeSession({ state: SessionState.KycPending });

      assertCanTransition(session.state, SessionState.KycApproved, makeContext(session, { kycApproved: true }), {
        reason: 'kyc_webhook_approved',
      });
      session = { ...session, state: SessionState.KycApproved };

      assertCanTransition(session.state, SessionState.Onboarding, makeContext(session), {
        reason: 'compliance_pack_submitted',
        subStatus: { compliance_handoff: 'pending' },
      });
      session = {
        ...session,
        state: SessionState.Onboarding,
        subStatus: { compliance_handoff: 'pending' },
      };

      assertCanTransition(
        session.state,
        SessionState.Onboarding,
        makeContext(session, { complianceSubmissionApproved: true }),
        {
          reason: 'compliance_partner_approved',
          subStatus: { compliance_handoff: 'ok' },
        },
      );
      session = {
        ...session,
        subStatus: { compliance_handoff: 'ok' },
      };

      assertCanTransition(session.state, SessionState.Onboarding, makeContext(session), {
        reason: 'named_account_provision_started',
        subStatus: { named_account: 'pending' },
      });
      session = {
        ...session,
        subStatus: { compliance_handoff: 'ok', named_account: 'pending' },
      };

      assertCanTransition(
        session.state,
        SessionState.Onboarding,
        makeContext(session, { namedAccountActive: true }),
        {
          reason: 'named_account_active',
          subStatus: { named_account: 'active', wallet: 'required' },
        },
      );
      session = {
        ...session,
        subStatus: { named_account: 'active', wallet: 'required' },
      };

      assertCanTransition(
        session.state,
        SessionState.QuotePending,
        makeContext(session, { hasWallet: true }),
        { reason: 'wallet_registered', subStatus: { wallet: 'registered' } },
      );
      session = { ...session, state: SessionState.QuotePending };

      assertCanTransition(session.state, SessionState.QuoteReceived, makeContext(session), {
        reason: 'quote_created',
      });
      session = { ...session, state: SessionState.QuoteReceived };

      assertCanTransition(session.state, SessionState.FundingPending, makeContext(session), {
        reason: 'order_submitted',
      });
    });
  });

  describe('assertCanTransition — guard rails', () => {
    it('rejects kyc_pending to quote_received when relax guards off', () => {
      const session = makeSession({ state: SessionState.KycPending });
      expect(() =>
        assertCanTransition(session.state, SessionState.QuoteReceived, makeContext(session), {
          relaxStateGuards: false,
          reason: 'quote_created',
        }),
      ).toThrow(SessionStateError);
    });

    it('allows kyc_pending to quote_received when relax guards on', () => {
      const session = makeSession({ state: SessionState.KycPending });
      expect(() =>
        assertCanTransition(session.state, SessionState.QuoteReceived, makeContext(session), {
          relaxStateGuards: true,
          reason: 'quote_created',
        }),
      ).not.toThrow();
    });

    it('rejects funding_pending to settling without settlement reason', () => {
      const session = makeSession({ state: SessionState.FundingPending });
      expect(() =>
        assertCanTransition(session.state, SessionState.Settling, makeContext(session), {
          reason: 'compliance_cleared',
        }),
      ).toThrow(SessionStateError);
    });

    it('allows funding_pending to settling with fiat_deposit_matched', () => {
      const session = makeSession({ state: SessionState.FundingPending });
      expect(() =>
        assertCanTransition(session.state, SessionState.Settling, makeContext(session), {
          reason: 'fiat_deposit_matched',
        }),
      ).not.toThrow();
    });

    it('allows onboarding self-loop on provision retry', () => {
      const session = makeSession({
        state: SessionState.Onboarding,
        subStatus: { named_account: 'pending' },
      });
      expect(() =>
        assertCanTransition(session.state, SessionState.Onboarding, makeContext(session), {
          reason: 'named_account_provision_failed',
          subStatus: { named_account: 'failed' },
        }),
      ).not.toThrow();
    });

    it('rejects any outbound transition from terminal states', () => {
      for (const terminal of [
        SessionState.Completed,
        SessionState.Failed,
        SessionState.Cancelled,
      ]) {
        const session = makeSession({ state: terminal });
        expect(() =>
          assertCanTransition(session.state, SessionState.KycPending, makeContext(session)),
        ).toThrow(SessionStateError);
      }
    });

    it('requires wallet for quote_pending', () => {
      const session = makeSession({
        state: SessionState.Onboarding,
        direction: SessionDirection.WalletToWallet,
        subStatus: { wallet: 'required' },
      });
      expect(() =>
        assertCanTransition(session.state, SessionState.QuotePending, makeContext(session), {
          relaxStateGuards: false,
          reason: 'quote_requested',
        }),
      ).toThrow(SessionStateError);

      expect(() =>
        assertCanTransition(
          session.state,
          SessionState.QuotePending,
          makeContext(session, { hasWallet: true }),
          { relaxStateGuards: false, reason: 'quote_requested' },
        ),
      ).not.toThrow();
    });

    it('rejects on-ramp Funded without payment authorisation', () => {
      const session = makeSession({
        state: SessionState.FundingPending,
        direction: SessionDirection.OnRamp,
      });
      expect(() =>
        assertCanTransition(session.state, SessionState.Funded, makeContext(session), {
          relaxStateGuards: false,
          reason: 'payment_authorisation_completed',
        }),
      ).toThrow(SessionStateError);

      expect(() =>
        assertCanTransition(
          session.state,
          SessionState.Funded,
          makeContext(session, { paymentAuthCompleted: true }),
          { relaxStateGuards: false, reason: 'payment_authorisation_completed' },
        ),
      ).not.toThrow();
    });

    it('rejects ramp Completed without payment authorisation', () => {
      const session = makeSession({
        state: SessionState.Settling,
        direction: SessionDirection.OffRamp,
      });
      expect(() =>
        assertCanTransition(session.state, SessionState.Completed, makeContext(session), {
          relaxStateGuards: false,
          reason: 'payout_completed',
        }),
      ).toThrow(SessionStateError);

      expect(() =>
        assertCanTransition(
          session.state,
          SessionState.Completed,
          makeContext(session, { paymentAuthCompleted: true }),
          { relaxStateGuards: false, reason: 'payout_completed' },
        ),
      ).not.toThrow();
    });

    it('wallet_to_wallet completes from any active state via transfer_completed', () => {
      const session = makeSession({
        state: SessionState.QuotePending,
        direction: SessionDirection.WalletToWallet,
      });
      expect(() =>
        assertCanTransition(session.state, SessionState.Completed, makeContext(session), {
          reason: 'transfer_completed',
        }),
      ).not.toThrow();
    });
  });
});
