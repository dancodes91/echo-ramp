import { describe, expect, it } from 'vitest';

import {
  fromAveniaChain,
  mapAveniaKyc,
  mapAveniaTicketStatus,
  moneyFromAveniaDecimal,
  parseAveniaWebhook,
  permitInstruction,
  pixInstruction,
  serializeAveniaInstruction,
  verifyAveniaWebhook,
  webhookEventId,
} from '../../src/adapters/avenia/avenia-map.js';
import { CHAIN_BASE } from '../../src/lib/chains.js';
import { moneyFromDecimalString } from '../../src/domain/money.js';
import { MovementStatus, VerificationStatus } from '../../src/types/index.js';

describe('avenia mapping', () => {
  it('maps ticket statuses onto the movement machine', () => {
    expect(mapAveniaTicketStatus('UNPAID').status).toBe(MovementStatus.Pending);
    expect(mapAveniaTicketStatus('PROCESSING').status).toBe(MovementStatus.Submitted);
    expect(mapAveniaTicketStatus('ON-HOLD').status).toBe(MovementStatus.Submitted);
    expect(mapAveniaTicketStatus('PAID').status).toBe(MovementStatus.Confirmed);
    expect(mapAveniaTicketStatus('FAILED').status).toBe(MovementStatus.Failed);
    expect(mapAveniaTicketStatus('PARTIAL-FAILED').status).toBe(MovementStatus.PartiallyConfirmed);
    expect(mapAveniaTicketStatus('CANCELED').status).toBe(MovementStatus.Cancelled);
  });

  it('maps KYC attempt status and result', () => {
    expect(mapAveniaKyc({ status: 'PENDING' }).status).toBe(VerificationStatus.Pending);
    expect(mapAveniaKyc({ status: 'PROCESSING' }).status).toBe(VerificationStatus.InReview);
    expect(mapAveniaKyc({ status: 'COMPLETED', result: 'APPROVED' }).status).toBe(
      VerificationStatus.Approved,
    );
    expect(mapAveniaKyc({ status: 'COMPLETED', result: 'REJECTED' }).status).toBe(
      VerificationStatus.Rejected,
    );
    expect(mapAveniaKyc({ status: 'EXPIRED' }).status).toBe(VerificationStatus.Expired);
  });

  it('rejects the custodial INTERNAL chain path', () => {
    expect(() => fromAveniaChain('INTERNAL')).toThrow(/INTERNAL/);
  });

  it('accepts an unsigned webhook in stub mode', () => {
    const result = verifyAveniaWebhook({ rawBody: '{}', headers: {} }, undefined);
    expect(result.verified).toBe(true);
    expect(result.reason).toBe('stub_unsigned');
  });

  it('parses ticket and KYC webhook envelopes', () => {
    const ticket = parseAveniaWebhook({
      event: {
        id: 'evt_ticket',
        accountId: 'sub_1',
        subscription: 'TICKET',
        data: {
          ticket: { id: 'avt_1', status: 'PAID', externalId: 'echo_1' },
        },
      },
    });
    expect(ticket.kind).toBe('movement');
    if (ticket.kind === 'movement') {
      expect(ticket.ref.id).toBe('avt_1');
      expect(ticket.status).toBe(MovementStatus.Confirmed);
    }

    const kyc = parseAveniaWebhook({
      event: {
        id: 'evt_kyc',
        accountId: 'sub_1',
        subscription: 'KYC',
        data: {
          subAccountId: 'sub_1',
          attempt: { userId: 'sub_1', status: 'COMPLETED', result: 'APPROVED' },
        },
      },
    });
    expect(kyc.kind).toBe('verification');
    if (kyc.kind === 'verification') {
      expect(kyc.status).toBe(VerificationStatus.Approved);
      expect(kyc.subject.id).toBe('sub_1');
    }

    expect(webhookEventId({ event: { id: 'evt_ticket', subscription: 'TICKET', data: {} } })).toBe(
      'evt_ticket',
    );
  });

  it('serialises PIX and permit instructions with decimal strings, not bigints', () => {
    const pix = serializeAveniaInstruction(
      pixInstruction({
        amount: moneyFromDecimalString('100.00', 2, 'BRL'),
        brCode: '00020126...',
        expiresAt: new Date('2026-01-01T00:00:00.000Z'),
      }),
    );
    expect(pix).toMatchObject({
      kind: 'pix',
      amount: '100.00',
      br_code: '00020126...',
    });
    expect(JSON.stringify(pix).includes('bigint')).toBe(false);

    const permit = serializeAveniaInstruction(
      permitInstruction({
        tokenAddress: '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913',
        spender: '0xA11CE00000000000000000000000000000000A11',
        amount: moneyFromDecimalString('20', 6, 'USDC'),
        deadline: new Date('2026-01-01T00:10:00.000Z'),
        typedData: { primaryType: 'Permit' },
        expiresAt: new Date('2026-01-01T00:10:00.000Z'),
      }),
    );
    expect(permit).toMatchObject({
      kind: 'erc2612_permit',
      chain: CHAIN_BASE,
      amount: '20.000000',
      spender: '0xA11CE00000000000000000000000000000000A11',
    });
  });

  it('converts Avenia JSON numbers at the boundary without String(number) scientific notation', () => {
    const fiat = moneyFromAveniaDecimal(110.5, 2, 'BRL');
    expect(fiat?.base).toBe(11050n);
    const crypto = moneyFromAveniaDecimal('20.5', 6, 'USDC');
    expect(crypto?.base).toBe(20500000n);
  });
});
