'use client';

import { Stack, Typography } from '@mui/material';
import type { ReactNode } from 'react';

import { ReceiptCard, type ReceiptRow } from '@/components/system/ReceiptCard';
import { explorerTxUrl } from '@/lib/explorer';
import type { PlatformRailOrder } from '@/lib/platformApi';
import { useRailOrder } from '@/lib/query/hooks';

function text(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

export function railInstructionRows(order: PlatformRailOrder): ReceiptRow[] {
  const instruction = order.instruction;
  const kind = text(instruction.kind);
  const rows: ReceiptRow[] = [];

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
        value: 'Pay this one-time account. Do not save it as a standing account.',
      },
      { label: 'Account name', value: text(instruction.account_name) },
      { label: 'Account number', value: text(instruction.account_number), copy: true },
      { label: 'Bank', value: text(instruction.bank_name) },
      { label: 'Expires', value: text(instruction.expires_at) },
    );
  } else if (kind === 'hosted') {
    rows.push({ label: 'Continue at', value: text(instruction.url), href: text(instruction.url) });
  } else if (kind === 'evm_erc20') {
    rows.push(
      { label: 'Action', value: 'Send this exact USDC amount from your Privy wallet' },
      { label: 'To', value: text(instruction.to), copy: true },
      { label: 'Amount', value: `${text(instruction.amount)} USDC` },
      { label: 'Expires', value: text(instruction.expires_at) || order.expires_at || '' },
    );
  }

  if (text(instruction.br_code)) {
    rows.push({ label: 'PIX brCode', value: text(instruction.br_code), copy: true });
  }
  if (text(instruction.spender)) {
    rows.push({ label: 'Permit spender', value: text(instruction.spender), copy: true });
  }
  if (text(instruction.upi_code)) {
    rows.push({ label: 'Pay UPI', value: text(instruction.upi_code), copy: true });
  }
  if (kind !== 'bank_transfer' && text(instruction.account_number) && text(instruction.ifsc)) {
    rows.push({
      label: 'IMPS collection',
      value: `${text(instruction.account_number)} · ${text(instruction.ifsc)}`,
      copy: true,
    });
  }

  return rows;
}

export function RailOrderReceipt({
  order,
  extra,
}: {
  order: PlatformRailOrder;
  extra?: ReactNode;
}) {
  const live = useRailOrder(order.id);
  const current = live.data ?? order;
  const explorer = explorerTxUrl(current.chain, current.refund_tx_hash);
  const rows: ReceiptRow[] = [
    { label: 'Provider', value: current.provider },
    { label: 'Direction', value: current.direction },
    {
      label: 'Fiat',
      value: `${current.fiat_amount} ${current.fiat_currency}`,
    },
    {
      label: 'Crypto',
      value: `${current.crypto_amount} ${current.asset}`,
    },
    { label: 'Chain', value: current.chain },
    { label: 'Rheza reference', value: current.external_reference, copy: true },
    { label: 'Provider reference', value: current.provider_ref ?? '', copy: true },
    { label: 'Failure', value: current.failure_reason ?? '' },
    ...railInstructionRows(current),
  ];

  return (
    <Stack spacing={1}>
      <ReceiptCard
        title={`Order ${current.id.slice(0, 8)}…`}
        status={current.status}
        rows={rows}
        explorerUrl={explorer}
        footer={
          extra ??
          (current.provider_status ? (
            <Typography color="text.secondary" sx={{ fontSize: '0.8rem' }}>
              Provider status · {current.provider_status}
            </Typography>
          ) : null)
        }
      />
    </Stack>
  );
}
