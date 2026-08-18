'use client';

import { Box, Chip, Stack, Typography } from '@mui/material';

import type { PlatformActivityItem } from '@/lib/platformApi';

function statusColor(status: string): 'success' | 'warning' | 'error' | 'default' {
  const value = status.toLowerCase();
  if (['completed', 'confirmed', 'settled', 'linked', 'approved', 'active'].includes(value)) {
    return 'success';
  }
  if (['failed', 'rejected'].includes(value)) {
    return 'error';
  }
  if (['pending', 'screening_passed', 'initiated'].includes(value)) {
    return 'warning';
  }
  return 'default';
}

export function ActivityList({
  items,
  empty = 'No activity yet for this account.',
}: {
  items: PlatformActivityItem[];
  empty?: string;
}) {
  if (items.length === 0) {
    return (
      <Typography color="text.secondary" sx={{ py: 3 }}>
        {empty}
      </Typography>
    );
  }

  return (
    <Stack spacing={1}>
      {items.map((item) => (
        <Box
          key={item.id}
          sx={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            px: 2,
            py: 1.5,
            borderRadius: 2,
            bgcolor: 'background.paperElevation',
          }}
        >
          <Box>
            <Typography sx={{ fontWeight: 700 }}>{item.title}</Typography>
            <Typography color="text.secondary" sx={{ fontSize: '0.75rem' }}>
              {new Date(item.created_at).toLocaleString()}
            </Typography>
          </Box>
          <Stack direction="row" spacing={1} alignItems="center">
            {item.amount ? (
              <Typography sx={{ fontFamily: 'ui-monospace, monospace', fontVariantNumeric: 'tabular-nums' }}>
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
