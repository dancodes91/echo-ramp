import { beforeEach, describe, expect, it, vi } from 'vitest';

import { PrivyKycAdapter } from '../../src/adapters/privy/privy-kyc.adapter.js';
import { PrivyClient } from '../../src/adapters/privy/privy.client.js';
import { MovementCapability, VerificationStatus, VerificationSubjectType } from '../../src/types/index.js';

const DID = 'did:privy:user-1';

describe('PrivyKycAdapter in stub mode', () => {
  beforeEach(() => {
    vi.stubEnv('ADAPTER_MODE', 'stub');
  });

  it('returns hosted TOS and KYC links without calling Privy', async () => {
    const adapter = new PrivyKycAdapter();
    const tos = await adapter.acceptTerms({
      subjectId: DID,
      subjectType: VerificationSubjectType.Individual,
      acceptedAt: new Date(),
      ipAddress: '127.0.0.1',
      idempotencyKey: 'tos-1',
    });
    const session = await adapter.startVerification({
      subjectId: DID,
      subjectType: VerificationSubjectType.Individual,
      idempotencyKey: 'kyc-1',
    });

    expect(tos.accepted).toBe(true);
    expect(tos.hostedUrl).toContain('accept-tos');
    expect(session.hostedUrl).toContain('verify');
    expect(session.status).toBe(VerificationStatus.Pending);
  });
});

describe('PrivyKycAdapter in live mode', () => {
  beforeEach(() => {
    vi.stubEnv('ADAPTER_MODE', 'live');
    vi.restoreAllMocks();
  });

  it('creates a user KYC link with explicit entity-independent endorsements', async () => {
    const client = new PrivyClient('app', 'secret', undefined, 'https://api.privy.io');
    const request = vi.spyOn(client, 'request').mockResolvedValue({
      provider: 'bridge',
      environment: 'sandbox',
      status: 'not_started',
      tos: { status: 'approved' },
      kyc: { status: 'not_started', link: 'https://bridge.withpersona.com/verify?x=1' },
      endorsements: [{ name: 'base', status: 'incomplete', missing: ['government_id_verification'] }],
      capabilities: { payin_fiat: 'pending' },
    });
    const adapter = new PrivyKycAdapter(client, false);

    const session = await adapter.startVerification({
      subjectId: DID,
      subjectType: VerificationSubjectType.Individual,
      email: 'user@example.com',
      redirectUrl: 'https://echo.example/kyc/complete',
      idempotencyKey: 'kyc-1',
    });

    expect(request).toHaveBeenCalledWith(expect.objectContaining({
      method: 'POST',
      path: `/users/${encodeURIComponent(DID)}/kyc/links`,
      body: expect.objectContaining({
        provider: 'bridge',
        email: 'user@example.com',
        redirect_uri: 'https://echo.example/kyc/complete',
        endorsements: ['base'],
      }),
    }));
    expect(session.hostedUrl).toContain('withpersona.com');
  });

  it('reads KYC status and maps only active capabilities', async () => {
    const client = new PrivyClient('app', 'secret', undefined, 'https://api.privy.io');
    vi.spyOn(client, 'request').mockResolvedValue({
      kyc_statuses: [
        {
          provider: 'bridge',
          environment: 'sandbox',
          status: 'active',
          kyc: { status: 'approved', rejection_reasons: [] },
          endorsements: [{ name: 'base', status: 'approved', missing: null }],
          capabilities: {
            payin_fiat: 'active',
            payout_fiat: 'pending',
            payin_crypto: 'active',
            payout_crypto: 'active',
          },
          requirements_due: [],
        },
      ],
      next_cursor: null,
    });
    const adapter = new PrivyKycAdapter(client, false);

    const snapshot = await adapter.getVerification({ provider: 'privy', id: DID });

    expect(snapshot.status).toBe(VerificationStatus.Approved);
    expect(snapshot.capabilities).toEqual([
      MovementCapability.FiatIn,
      MovementCapability.CryptoIn,
      MovementCapability.CryptoOut,
    ]);
  });

  it('parses user.kyc.updated into a verification event', () => {
    const adapter = new PrivyKycAdapter(
      new PrivyClient('app', 'secret', undefined, 'https://api.privy.io'),
      false,
    );
    const event = adapter.parseWebhook({
      rawBody: JSON.stringify({
        type: 'user.kyc.updated',
        user_id: DID,
        provider: 'bridge',
        data: {
          status: 'active',
          kyc: { status: 'approved' },
          capabilities: { payin_fiat: 'active', payout_fiat: 'pending' },
        },
      }),
      headers: {},
    });

    expect(event).toMatchObject({
      kind: 'verification',
      subject: { provider: 'privy', id: DID },
      status: VerificationStatus.Approved,
      capabilities: [MovementCapability.FiatIn],
      providerStatus: 'approved',
    });
  });

  it('requires email for live business KYB TOS', async () => {
    const client = new PrivyClient('app', 'secret', undefined, 'https://api.privy.io');
    const adapter = new PrivyKycAdapter(client, false);
    await expect(
      adapter.acceptTerms({
        subjectId: 'org_1',
        subjectType: VerificationSubjectType.Business,
        acceptedAt: new Date(),
        ipAddress: '127.0.0.1',
        idempotencyKey: 'tos-biz',
      }),
    ).rejects.toThrow(/email/);
  });

  it('picks the Bridge status that matches the configured environment', async () => {
    const client = new PrivyClient('app', 'secret', undefined, 'https://api.privy.io');
    vi.spyOn(client, 'request').mockResolvedValue({
      kyc_statuses: [
        {
          provider: 'bridge',
          environment: 'production',
          status: 'incomplete',
          kyc: { status: 'rejected', rejection_reasons: ['bad'] },
          capabilities: {},
        },
        {
          provider: 'bridge',
          environment: 'sandbox',
          status: 'active',
          kyc: { status: 'approved', rejection_reasons: [] },
          endorsements: [{ name: 'base', status: 'approved', missing: null }],
          capabilities: { payin_fiat: 'active', payin_crypto: 'active' },
        },
      ],
      next_cursor: null,
    });
    const adapter = new PrivyKycAdapter(client, false);
    const snapshot = await adapter.getVerification({ provider: 'privy', id: DID });
    expect(snapshot.status).toBe(VerificationStatus.Approved);
    expect(snapshot.providerStatus).toBe('approved');
  });
});
