export interface InstructionRow {
  label: string;
  value: string;
  copy?: boolean;
  href?: boolean;
}

function text(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

export function instructionRows(instruction: Record<string, unknown>): InstructionRow[] {
  const kind = text(instruction.kind);
  const rows: InstructionRow[] = [];

  if (kind === 'mobile_money') {
    rows.push(
      { label: 'Action', value: 'Approve the mobile money prompt on the handset' },
      { label: 'Phone', value: text(instruction.phone_number), copy: true },
      { label: 'Operator', value: text(instruction.operator) },
    );
  } else if (kind === 'bank_transfer') {
    rows.push(
      {
        label: 'Action',
        value: instruction.reusable
          ? 'Send a transfer to this standing account. No memo is required.'
          : 'Pay this one-time account. Do not save it as a standing account.',
      },
      { label: 'Account name', value: text(instruction.account_name) },
      { label: 'Account number', value: text(instruction.account_number), copy: true },
      { label: 'Bank', value: text(instruction.bank_name) },
      { label: 'Routing', value: text(instruction.routing_number), copy: true },
      { label: 'IFSC', value: text(instruction.ifsc), copy: true },
      { label: 'Expires', value: text(instruction.expires_at) },
    );
  } else if (kind === 'hosted') {
    rows.push({ label: 'Continue at', value: text(instruction.url), href: true });
  } else if (kind === 'evm_erc20') {
    rows.push(
      { label: 'Action', value: 'Send this exact token amount from your Privy wallet' },
      { label: 'To', value: text(instruction.to), copy: true },
      { label: 'Token', value: text(instruction.token_address), copy: true },
      { label: 'Amount', value: `${text(instruction.amount)} ${text(instruction.asset) || 'USDC'}` },
      { label: 'Chain', value: text(instruction.chain) },
    );
  } else if (kind === 'pix') {
    rows.push(
      { label: 'Action', value: 'Pay this PIX copy-and-paste code' },
      { label: 'PIX brCode', value: text(instruction.br_code), copy: true },
    );
  } else if (kind === 'upi') {
    rows.push(
      { label: 'Action', value: 'Pay by UPI, then submit the UTR' },
      { label: 'UPI', value: text(instruction.upi_code), copy: true },
    );
  } else if (kind === 'erc2612_permit') {
    rows.push(
      { label: 'Action', value: 'Sign the EIP-2612 permit so Avenia can pull USDC' },
      { label: 'Spender', value: text(instruction.spender), copy: true },
      { label: 'Amount', value: `${text(instruction.amount)} ${text(instruction.asset) || 'USDC'}` },
    );
  }

  return rows.filter((row) => row.value.length > 0 || row.label === 'Action');
}
