import { describe, expect, it } from 'vitest';

import {
  deriveWalletStepPhase,
  walletStepBadge,
  walletStepHint,
  walletStepLabel,
} from './wallet-step-ui.js';

describe('wallet-step-ui', () => {
  it('maps create intent while connecting to creating', () => {
    expect(
      deriveWalletStepPhase({
        configured: true,
        status: 'connecting',
        intent: 'create',
      }),
    ).toBe('creating');
  });

  it('maps connect intent while connecting to connecting', () => {
    expect(
      deriveWalletStepPhase({
        configured: true,
        status: 'connecting',
        intent: 'connect',
      }),
    ).toBe('connecting');
  });

  it('maps live SDK statuses to UX phases', () => {
    expect(
      deriveWalletStepPhase({ configured: true, status: 'connected', intent: null }),
    ).toBe('connected');
    expect(
      deriveWalletStepPhase({ configured: true, status: 'error', intent: 'create' }),
    ).toBe('error');
    expect(
      deriveWalletStepPhase({ configured: true, status: 'disconnected', intent: null }),
    ).toBe('disconnected');
    expect(
      deriveWalletStepPhase({ configured: false, status: 'idle', intent: null }),
    ).toBe('unconfigured');
  });

  it('exposes badge + copy for each phase', () => {
    expect(walletStepBadge('connected')).toBe('success');
    expect(walletStepBadge('creating')).toBe('pending');
    expect(walletStepBadge('error')).toBe('error');
    expect(walletStepLabel('creating')).toBe('Creating wallet');
    expect(walletStepLabel('connecting')).toBe('Signing in');
    expect(walletStepHint('disconnected')).toMatch(/disconnected/i);
  });
});
