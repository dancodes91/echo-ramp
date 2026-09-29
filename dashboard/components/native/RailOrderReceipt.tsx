'use client';

import { Stack, Typography, Box } from '@mui/material';
import type { ReactNode } from 'react';
import { QRCodeSVG } from 'qrcode.react';

import { ReceiptCard, type ReceiptRow } from '@/components/system/ReceiptCard';
import { explorerTxUrl } from '@/lib/explorer';
import type { PlatformRailOrder } from '@/lib/platformApi';
import { portalDirectionLabel, portalIsCashOut, portalPlaceName } from '@/lib/portal-language';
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
      { label: 'Action', value: 'Send this exact amount from your account' },
      { label: 'To', value: text(instruction.to), copy: true },
      { label: 'Amount', value: text(instruction.amount) },
      { label: 'Expires', value: text(instruction.expires_at) || order.expires_at || '' },
    );
  }

  if (text(instruction.br_code)) {
    rows.push({ label: 'PIX brCode', value: text(instruction.br_code), copy: true });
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
  const status = current.status.toLowerCase();
  const failed = ['failed', 'rejected', 'cancelled', 'canceled', 'expired'].includes(status);
  const done = ['confirmed', 'completed', 'settled'].includes(status);
  const cashOut = portalIsCashOut(current.direction);
  const rows: ReceiptRow[] = [
    { label: 'Method', value: portalPlaceName(current.provider) },
    { label: 'Direction', value: portalDirectionLabel(current.direction) },
    {
      label: 'You send',
      value: cashOut ? current.crypto_amount : `${current.fiat_amount} ${current.fiat_currency}`,
    },
    {
      label: 'You receive',
      value: cashOut ? `${current.fiat_amount} ${current.fiat_currency}` : current.crypto_amount,
    },
    { label: 'Rheza reference', value: current.external_reference, copy: true },
    { label: 'Reference', value: current.provider_ref ?? '', copy: true },
    { label: 'Failure', value: current.failure_reason ?? '' },
    ...railInstructionRows(current),
  ];

  const qrPayload = text(current.instruction.br_code) || text(current.instruction.upi_code);

  return (
    <Stack spacing={1.5}>
      <OrderTimeline created failed={failed} done={done} />
      {qrPayload ? (
        <Stack alignItems="flex-start" spacing={1}>
          <Box
            sx={{
              p: 1.25,
              bgcolor: '#FFFFFF',
              borderRadius: 2,
              border: '1px solid',
              borderColor: 'divider',
            }}
          >
            <QRCodeSVG value={qrPayload} size={148} />
          </Box>
          <Typography color="text.secondary" sx={{ fontSize: '0.75rem' }}>
            Scan to pay · copy the reference from the receipt
          </Typography>
        </Stack>
      ) : null}
      <ReceiptCard
        title={`Order ${current.id.slice(0, 8)}…`}
        status={current.status}
        rows={rows}
        explorerUrl={explorer}
        footer={
          extra ??
          (current.provider_status ? (
            <Typography color="text.secondary" sx={{ fontSize: '0.8rem' }}>
              Status detail · {current.provider_status}
            </Typography>
          ) : null)
        }
      />
    </Stack>
  );
}

function OrderTimeline({
  created,
  failed,
  done,
}: {
  created: boolean;
  failed: boolean;
  done: boolean;
}) {
  const pending = created && !done && !failed;
  const items = [
    { label: 'Created', on: created },
    { label: pending ? 'In progress' : done ? 'Confirmed' : failed ? 'Failed' : 'In progress', on: pending || done || failed },
    { label: done ? 'Settled' : failed ? 'Stopped' : 'Settlement', on: done || failed },
  ];
  return (
    <Stack direction="row" spacing={1} sx={{ px: 0.5 }}>
      {items.map((item) => (
        <Stack key={item.label} spacing={0.5} sx={{ flex: 1, minWidth: 0 }}>
          <Box
            sx={{
              height: 4,
              borderRadius: 99,
              bgcolor: item.on ? 'primary.main' : 'divider',
            }}
          />
          <Typography color="text.secondary" sx={{ fontSize: '0.7rem', fontWeight: 650 }}>
            {item.label}
          </Typography>
        </Stack>
      ))}
    </Stack>
  );
}
