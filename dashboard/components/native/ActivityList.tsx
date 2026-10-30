'use client';

import {
  AccountBalanceWallet,
  Payments,
  ReceiptLong,
  SwapHoriz,
  SouthWest,
} from '@mui/icons-material';
import { Box, Stack, Typography } from '@mui/material';
import type { ReactNode } from 'react';

import { LiveStatusChip } from '@/components/system/LiveStatusChip';
import type { PlatformActivityItem } from '@/lib/platformApi';
import { portalActivityKind, portalActivityTitle, portalAssetSuffix } from '@/lib/portal-language';

import { EmptyState } from './MoneyHero';

function KindIcon({ kind }: { kind: PlatformActivityItem['kind'] }) {
  const sx = { fontSize: 18, color: 'text.secondary' };
  if (kind === 'wallet' || kind === 'wallet_action') {
    return <AccountBalanceWallet sx={sx} />;
  }
  if (kind === 'rail_order' || kind === 'order') {
    return <Payments sx={sx} />;
  }
  if (kind === 'transfer' || kind === 'business_payment') {
    return <SwapHoriz sx={sx} />;
  }
  if (kind === 'bank_link') {
    return <SouthWest sx={sx} />;
  }
  return <ReceiptLong sx={sx} />;
}

export function ActivityList({
  items,
  emptyTitle = 'No activity yet',
  emptyDescription = 'Sends, adds, and bank links for this account show up here.',
  emptyAction,
  onSelect,
}: {
  items: PlatformActivityItem[];
  emptyTitle?: string;
  emptyDescription?: string;
  emptyAction?: ReactNode;
  onSelect?: (item: PlatformActivityItem) => void;
}) {
  if (items.length === 0) {
    return (
      <Box>
        <EmptyState title={emptyTitle} description={emptyDescription} />
        {emptyAction}
      </Box>
    );
  }

  return (
    <Stack spacing={0.75}>
      {items.map((item) => (
        <Box
          key={item.id}
          component={onSelect ? 'button' : 'div'}
          type={onSelect ? 'button' : undefined}
          onClick={onSelect ? () => onSelect(item) : undefined}
          sx={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: 1.5,
            px: 2.5,
            py: 2,
            borderRadius: 2,
            bgcolor: 'background.paperElevation',
            border: 'none',
            width: '100%',
            textAlign: 'left',
            cursor: onSelect ? 'pointer' : 'default',
            font: 'inherit',
            color: 'inherit',
            '&:hover': onSelect
              ? { bgcolor: 'background.paperElevationHigher' }
              : undefined,
          }}
        >
          <Stack direction="row" spacing={1.25} alignItems="center" sx={{ minWidth: 0, flex: 1 }}>
            <Box
              sx={{
                width: 36,
                height: 36,
                borderRadius: 1.5,
                bgcolor: 'background.paper',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0,
              }}
            >
              <KindIcon kind={item.kind} />
            </Box>
            <Box sx={{ minWidth: 0 }}>
              <Typography sx={{ fontWeight: 700, fontSize: '0.9rem' }}>{portalActivityTitle(item)}</Typography>
              <Typography color="text.secondary" sx={{ fontSize: '0.75rem' }}>
                {new Date(item.created_at).toLocaleString()}
                {item.kind !== 'transfer' ? ` · ${portalActivityKind(item.kind)}` : ''}
              </Typography>
            </Box>
          </Stack>
          <Stack direction="row" spacing={1.25} alignItems="center" flexShrink={0}>
            {item.amount ? (
              <Typography
                sx={{
                  fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
                  fontVariantNumeric: 'tabular-nums',
                  textAlign: 'right',
                  minWidth: 96,
                  fontWeight: 650,
                }}
              >
                {item.direction === 'out' ? '−' : item.direction === 'in' ? '+' : ''}
                {item.amount}
                {portalAssetSuffix(item.asset) ? ` ${portalAssetSuffix(item.asset)}` : ''}
              </Typography>
            ) : null}
            <LiveStatusChip status={item.status} />
          </Stack>
        </Box>
      ))}
    </Stack>
  );
}
