'use client';

import { Box, Stack, Typography } from '@mui/material';
import type { ReactNode } from 'react';

type Tone = 'info' | 'locked' | 'warning' | 'success';

const TONE: Record<
  Tone,
  { border: string; bg: string; label: string }
> = {
  info: {
    border: 'rgba(93, 87, 224, 0.35)',
    bg: 'rgba(93, 87, 224, 0.08)',
    label: 'Note',
  },
  locked: {
    border: 'rgba(143, 163, 232, 0.4)',
    bg: 'rgba(143, 163, 232, 0.08)',
    label: 'Locked',
  },
  warning: {
    border: 'rgba(251, 191, 36, 0.4)',
    bg: 'rgba(251, 191, 36, 0.08)',
    label: 'Check',
  },
  success: {
    border: 'rgba(52, 211, 153, 0.4)',
    bg: 'rgba(52, 211, 153, 0.08)',
    label: 'Ready',
  },
};

export function Callout({
  tone = 'info',
  title,
  children,
  action,
}: {
  tone?: Tone;
  title?: string;
  children: ReactNode;
  action?: ReactNode;
}) {
  const palette = TONE[tone];
  return (
    <Box
      sx={{
        px: 2.75,
        py: 2.5,
        borderRadius: 1,
        border: '1px solid',
        borderColor: palette.border,
        bgcolor: palette.bg,
      }}
    >
      <Stack
        direction={{ xs: 'column', sm: 'row' }}
        spacing={1.5}
        alignItems={{ xs: 'flex-start', sm: 'center' }}
        justifyContent="space-between"
      >
        <Box sx={{ minWidth: 0 }}>
          {title ? (
            <Typography sx={{ fontWeight: 700, fontSize: '0.8rem', letterSpacing: '0.04em', mb: 0.35 }}>
              {title}
            </Typography>
          ) : null}
          <Typography color="text.secondary" sx={{ fontSize: '0.85rem', lineHeight: 1.5 }}>
            {children}
          </Typography>
        </Box>
        {action}
      </Stack>
    </Box>
  );
}
