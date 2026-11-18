import { describe, expect, it } from 'vitest';

import { EmailDeliveryError, type EmailProvider } from '../../src/adapters/contracts/email.provider.js';
import { ResendEmailProvider } from '../../src/adapters/email/resend-email.adapter.js';
import { S3DocumentStorage } from '../../src/adapters/storage/s3-document-storage.adapter.js';
import { directFundingEffect, directFundingSources } from '../../src/domain/trade-settlement.js';
import { createInvitationEmailService, invitationLink } from '../../src/services/invitation-email.service.js';

const TOKEN = '0x1c7D4B196Cb0C7B01d743Fbc6116a902379C7238';
const SAFE = '0x4444444444444444444444444444444444444444';
const IMPORTER_SIGNER = '0x1111111111111111111111111111111111111111';
const TREASURY = '0x5555555555555555555555555555555555555555';
const SHA = 'a'.repeat(64);

function funding(overrides: Partial<Parameters<typeof directFundingEffect>[0]> = {}) {
  return directFundingEffect({
    fromAddress: IMPORTER_SIGNER,
    recipient: SAFE,
    tokenAddress: TOKEN,
    amountBase: 1_000_000n,
    decimals: 6,
    expectedToken: TOKEN,
    tradeSafeAddress: SAFE,
    allowedSources: directFundingSources({ importerOwner: IMPORTER_SIGNER, importerTreasury: TREASURY }),
    tradeCents: 100_000n,
    confirmedFundedCents: 0n,
    ...overrides,
  });
}

describe('directFundingEffect', () => {
  it('funds a USDC log from the importer signer to the trade Safe', () => {
    expect(funding()).toEqual({ effect: 'fund', addCents: 100n });
    expect(funding({ fromAddress: TREASURY.toLowerCase() })).toEqual({ effect: 'fund', addCents: 100n });
  });

  it('keeps a log that breaks a rule off the escrow balance', () => {
    expect(funding({ fromAddress: '0x9999999999999999999999999999999999999999' }).effect).toBe('unmatched');
    expect(funding({ recipient: TREASURY }).effect).toBe('unmatched');
    expect(funding({ tokenAddress: '0x0000000000000000000000000000000000000001' }).effect).toBe('unmatched');
    expect(funding({ amountBase: 1_000_001n }).effect).toBe('unmatched');
    expect(funding({ confirmedFundedCents: 99_950n }).effect).toBe('unmatched');
  });

  it('funds the exact remainder', () => {
    expect(funding({ confirmedFundedCents: 99_900n })).toEqual({ effect: 'fund', addCents: 100n });
  });
});

describe('S3DocumentStorage', () => {
  const credentials = { accessKeyId: 'AKIDEXAMPLE', secretAccessKey: 'secret-for-tests' };
  const now = () => new Date('2026-11-18T12:00:00Z');

  it('signs the upload content type and SHA-256 so S3 verifies the bytes', async () => {
    const storage = new S3DocumentStorage({ bucket: 'rheza-docs', region: 'us-east-1', credentials, urlTtlSecs: 300, now });
    const target = await storage.createUploadTarget({ key: 'trades/t/d', mediaType: 'application/pdf', sizeBytes: 10, sha256Hex: SHA });
    const url = new URL(target.url);
    expect(url.host).toBe('rheza-docs.s3.us-east-1.amazonaws.com');
    expect(url.pathname).toBe('/trades/t/d');
    expect(url.searchParams.get('X-Amz-SignedHeaders')).toBe('content-type;host;x-amz-checksum-sha256');
    expect(url.searchParams.get('X-Amz-Expires')).toBe('300');
    expect(target.headers['x-amz-checksum-sha256']).toBe(Buffer.from(SHA, 'hex').toString('base64'));
    expect(target.expiresAt.toISOString()).toBe('2026-11-18T12:05:00.000Z');
  });

  it('reads size and checksum back from HEAD, and treats 404 as not uploaded', async () => {
    const seen: RequestInit[] = [];
    const fetchImpl = (async (_url: string, init: RequestInit) => {
      seen.push(init);
      return new Response(null, {
        status: 200,
        headers: { 'content-length': '10', 'x-amz-checksum-sha256': Buffer.from(SHA, 'hex').toString('base64') },
      });
    }) as unknown as typeof fetch;
    const storage = new S3DocumentStorage({ bucket: 'b', region: 'us-east-1', credentials, urlTtlSecs: 60, now, fetchImpl });
    expect(await storage.inspect('trades/t/d')).toEqual({ sizeBytes: 10, sha256Hex: SHA });
    expect(seen[0]?.headers).toEqual({ 'x-amz-checksum-mode': 'ENABLED' });

    const missing = new S3DocumentStorage({
      bucket: 'b',
      region: 'us-east-1',
      credentials,
      urlTtlSecs: 60,
      now,
      fetchImpl: (async () => new Response(null, { status: 404 })) as unknown as typeof fetch,
    });
    expect(await missing.inspect('trades/t/d')).toBeNull();
  });
});

describe('ResendEmailProvider', () => {
  it('posts once with the idempotency key and returns the message id', async () => {
    const calls: { url: string; init: RequestInit }[] = [];
    const provider = new ResendEmailProvider({
      apiKey: 're_test',
      from: 'Rheza <invites@example.com>',
      baseUrl: 'https://api.resend.test/',
      fetchImpl: (async (url: string, init: RequestInit) => {
        calls.push({ url, init });
        return Response.json({ id: 'msg_1' });
      }) as unknown as typeof fetch,
    });
    const sent = await provider.send({ to: 'a@example.com', subject: 's', text: 't', html: '<p>t</p>', idempotencyKey: 'k1' });
    expect(sent.providerMessageId).toBe('msg_1');
    expect(calls[0]?.url).toBe('https://api.resend.test/emails');
    expect((calls[0]?.init.headers as Record<string, string>)['Idempotency-Key']).toBe('k1');
    expect(JSON.parse(String(calls[0]?.init.body)).to).toEqual(['a@example.com']);
  });

  it('turns a refusal or malformed reply into a delivery error', async () => {
    const refusing = new ResendEmailProvider({
      apiKey: 're_test',
      from: 'x@example.com',
      baseUrl: 'https://api.resend.test',
      fetchImpl: (async () => new Response('{}', { status: 422 })) as unknown as typeof fetch,
    });
    await expect(refusing.send({ to: 'a@example.com', subject: 's', text: 't', html: 't', idempotencyKey: 'k' }))
      .rejects.toBeInstanceOf(EmailDeliveryError);
    const malformed = new ResendEmailProvider({
      apiKey: 're_test',
      from: 'x@example.com',
      baseUrl: 'https://api.resend.test',
      fetchImpl: (async () => Response.json({ nope: true })) as unknown as typeof fetch,
    });
    await expect(malformed.send({ to: 'a@example.com', subject: 's', text: 't', html: 't', idempotencyKey: 'k' }))
      .rejects.toThrow(/unexpected response/);
  });
});

describe('invitation email service', () => {
  function fakeRepo() {
    const rows = new Map<string, { id: string; status: 'sending' | 'sent' | 'failed' }>();
    return {
      rows,
      async begin(input: { idempotencyKey: string }) {
        const existing = rows.get(input.idempotencyKey);
        if (existing && existing.status !== 'failed') return { id: existing.id, claimed: false, status: existing.status };
        const row = { id: existing?.id ?? `row-${rows.size + 1}`, status: 'sending' as const };
        rows.set(input.idempotencyKey, row);
        return { id: row.id, claimed: true, status: row.status };
      },
      async markSent(id: string) {
        for (const row of rows.values()) if (row.id === id) row.status = 'sent';
      },
      async markFailed(id: string) {
        for (const row of rows.values()) if (row.id === id) row.status = 'failed';
      },
    };
  }
  const input = {
    invitationId: 'inv-1',
    email: 'buyer@example.com',
    token: 'secret-token',
    purpose: 'counterparty' as const,
    invitingBusinessName: 'Northgate <Foods>',
    expiresAt: new Date('2026-12-01T00:00:00Z'),
  };

  it('sends one message per invitation with the token only in the link fragment', async () => {
    const sent: Parameters<EmailProvider['send']>[0][] = [];
    const provider: EmailProvider = {
      id: 'resend',
      async send(message) {
        sent.push(message);
        return { providerMessageId: 'msg' };
      },
    };
    const repo = fakeRepo();
    const service = createInvitationEmailService({ provider: () => provider, appUrl: () => 'https://app.example/', repo });
    expect(await service.send(input)).toEqual({ emailSent: true });
    expect(await service.send(input)).toEqual({ emailSent: true });
    expect(sent).toHaveLength(1);
    expect(sent[0]?.idempotencyKey).toBe('workspace-invitation:inv-1');
    expect(sent[0]?.text).toContain(invitationLink('https://app.example', 'secret-token'));
    expect(sent[0]?.text).toContain('/platform/invitations#secret-token');
    expect(sent[0]?.html).toContain('Northgate &lt;Foods&gt;');
  });

  it('reports a failed delivery without failing the invitation, and skips when email is off', async () => {
    const provider: EmailProvider = {
      id: 'resend',
      async send() {
        throw new EmailDeliveryError('refused', 500);
      },
    };
    const repo = fakeRepo();
    const service = createInvitationEmailService({ provider: () => provider, appUrl: () => 'https://app.example', repo });
    expect(await service.send(input)).toEqual({ emailSent: false });
    expect(repo.rows.get('workspace-invitation:inv-1')?.status).toBe('failed');

    const off = createInvitationEmailService({ provider: () => null, appUrl: () => undefined, repo: fakeRepo() });
    expect(await off.send(input)).toEqual({ emailSent: false });
    const noAddress = createInvitationEmailService({ provider: () => provider, appUrl: () => 'https://app.example', repo: fakeRepo() });
    expect(await noAddress.send({ ...input, email: null })).toEqual({ emailSent: false });
  });

  it('tells a trade guest where the trade is, once', async () => {
    const sent: Parameters<EmailProvider['send']>[0][] = [];
    const provider: EmailProvider = {
      id: 'resend',
      async send(message) {
        sent.push(message);
        return { providerMessageId: 'msg' };
      },
    };
    const service = createInvitationEmailService({ provider: () => provider, appUrl: () => 'https://app.example', repo: fakeRepo() });
    const guest = { participantId: 'p-1', tradeId: 't-1', email: 'agent@example.com', invitingBusinessName: 'Northgate', canAttach: true };
    expect(await service.sendTradeParticipant(guest)).toEqual({ emailSent: true });
    expect(await service.sendTradeParticipant(guest)).toEqual({ emailSent: true });
    expect(sent).toHaveLength(1);
    expect(sent[0]?.idempotencyKey).toBe('trade-participant:p-1');
    expect(sent[0]?.text).toContain('https://app.example/platform/trades/t-1');
    expect(sent[0]?.text).toContain('view, message, and add documents');
  });
});
