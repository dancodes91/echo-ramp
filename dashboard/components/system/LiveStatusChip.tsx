'use client';

import { Chip } from '@mui/material';

import { isInFlightStatus, isTerminalStatus } from '@/lib/query/inFlight';

function colorFor(status: string): 'success' | 'warning' | 'error' | 'default' {
  const value = status.toLowerCase();
  if (['completed', 'confirmed', 'settled', 'linked', 'approved', 'active'].includes(value)) {
    return 'success';
  }
  if (['failed', 'rejected', 'cancelled', 'canceled', 'expired'].includes(value)) {
    return 'error';
  }
  if (isInFlightStatus(value)) {
    return 'warning';
  }
  return 'default';
}

export function LiveStatusChip({ status }: { status: string }) {
  const inFlight = isInFlightStatus(status);
  return (
    <Chip
      size="small"
      color={colorFor(status)}
      label={status.replace(/_/g, ' ')}
      variant={isTerminalStatus(status) && !inFlight ? 'outlined' : 'filled'}
      sx={
        inFlight
          ? {
              animation: 'echoPulse 1.6s ease-in-out infinite',
              '@keyframes echoPulse': {
                '0%, 100%': { opacity: 1 },
                '50%': { opacity: 0.55 },
              },
            }
          : undefined
      }
    />
  );
}
