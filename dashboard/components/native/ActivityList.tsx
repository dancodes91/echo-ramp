'use client';

import { Box, Chip, Stack, Typography } from '@mui/material';
import type { ReactNode } from 'react';

import type { PlatformActivityItem } from '@/lib/platformApi';

import { EmptyState } from './MoneyHero';

function statusColor(status: string): 'success' | 'warning' | 'error' | 'default' {
  const value = status.toLowerCase();
  if (['completed', 'confirmed', 'settled', 'linked', 'approved', 'active'].includes(value)) {
    return 'success';
  }
  if (['failed', 'rejected'].includes(value)) {
    return 'error';
  }
  if (['pending', 'screening_passed', 'initiated', 'submitted'].includes(value)) {
    return 'warning';
  }
  return 'default';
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
    <Stack spacing={1}>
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
            px: 2,
            py: 1.5,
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
          <Box sx={{ minWidth: 0, pr: 1 }}>
            <Typography sx={{ fontWeight: 700 }}>{item.title}</Typography>
            <Typography color="text.secondary" sx={{ fontSize: '0.75rem' }}>
              {new Date(item.created_at).toLocaleString()}
              {item.kind !== 'transfer' ? ` · ${item.kind.replace(/_/g, ' ')}` : ''}
            </Typography>
          </Box>
          <Stack direction="row" spacing={1} alignItems="center" flexShrink={0}>
            {item.amount ? (
              <Typography
                sx={{ fontFamily: 'ui-monospace, monospace', fontVariantNumeric: 'tabular-nums' }}
              >
                {item.direction === 'out' ? '−' : item.direction === 'in' ? '+' : ''}
                {item.amount} {item.asset ?? ''}
              </Typography>
            ) : null}
            <Chip size="small" label={item.status.replace(/_/g, ' ')} color={statusColor(item.status)} />
          </Stack>
        </Box>
      ))}
    </Stack>
  );
}
