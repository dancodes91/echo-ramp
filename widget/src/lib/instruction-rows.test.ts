import { describe, expect, it } from 'vitest';

import { instructionRows } from './instruction-rows.js';

describe('instructionRows', () => {
  it('renders evm_erc20 destinations from the server, not invented addresses', () => {
    const rows = instructionRows({
      kind: 'evm_erc20',
      to: '0xabc',
      token_address: '0xusdc',
      amount: '10',
      asset: 'USDC',
      chain: 'eip155:8453',
    });
    expect(rows.find((row) => row.label === 'To')?.value).toBe('0xabc');
    expect(rows.some((row) => row.value.includes('rPT1'))).toBe(false);
  });

  it('renders pix, upi, hosted, and mobile money kinds', () => {
    expect(instructionRows({ kind: 'pix', br_code: '000201' }).some((row) => row.copy)).toBe(true);
    expect(instructionRows({ kind: 'upi', upi_code: 'pay@upi' })[1]?.value).toBe('pay@upi');
    expect(instructionRows({ kind: 'hosted', url: 'https://pay.example' })[0]?.href).toBe(true);
    expect(instructionRows({ kind: 'mobile_money', phone_number: '2547' })[1]?.value).toBe('2547');
    expect(instructionRows({ kind: 'bank_transfer', account_number: '123', reusable: false })[0]?.value).toMatch(
      /one-time/,
    );
    expect(instructionRows({ kind: 'erc2612_permit', spender: '0xsp', amount: '10', asset: 'USDC' })[1]?.value).toBe(
      '0xsp',
    );
  });
});
