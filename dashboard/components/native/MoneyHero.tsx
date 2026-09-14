'use client';

import { Box, Button, Stack, Typography } from '@mui/material';
import Link from 'next/link';
import type { ReactNode } from 'react';

import { formatDecimalDisplay } from '@/lib/forms/amount';

export function EmptyState({
  title,
  description,
  actionLabel,
  onAction,
  actionHref,
}: {
  title: string;
  description?: string;
  actionLabel?: string;
  onAction?: () => void;
  actionHref?: string;
}) {
  return (
    <Stack spacing={1.5} alignItems="flex-start" sx={{ py: 4, px: 1 }}>
      <Typography sx={{ fontWeight: 700 }}>{title}</Typography>
      {description ? (
        <Typography color="text.secondary" sx={{ fontSize: '0.9rem', maxWidth: 420 }}>
          {description}
        </Typography>
      ) : null}
      {actionLabel && actionHref ? (
        <Button variant="contained" component={Link} href={actionHref}>
          {actionLabel}
        </Button>
      ) : null}
      {actionLabel && onAction && !actionHref ? (
        <Button variant="contained" onClick={onAction}>
          {actionLabel}
        </Button>
      ) : null}
    </Stack>
  );
}

export function formatMoney(amount: string | null | undefined, currency = 'USD') {
  if (amount == null || amount === '') {
    return '—';
  }
  return `${formatDecimalDisplay(amount)} ${currency}`;
}

export function MoneyHero({
  label,
  amount,
  currency,
  subtitle,
  actions,
  icon,
}: {
  label: string;
  amount: string | null | undefined;
  currency?: string;
  subtitle?: string;
  actions?: ReactNode;
  icon?: ReactNode;
}) {
  return (
    <Box
      sx={{
        p: 3,
        borderRadius: 2.5,
        minWidth: 280,
        flex: '1 1 320px',
        border: '1px solid',
        borderColor: 'divider',
        backgroundImage: (theme) =>
          theme.palette.mode === 'dark'
            ? 'linear-gradient(160deg, rgba(249, 25, 250, 0.28) 0%, rgba(71, 121, 246, 0.12) 42%, rgba(13, 6, 20, 0.9) 100%)'
            : 'linear-gradient(160deg, rgba(249, 25, 250, 0.12), #FFFFFF)',
        bgcolor: 'background.paper',
      }}
    >
      <Stack direction="row" spacing={1} alignItems="center" sx={{ mb: 1 }}>
        {icon}
        <Typography color="text.secondary" sx={{ fontSize: '0.85rem', fontWeight: 600 }}>
          {label}
        </Typography>
      </Stack>
      <Typography
        variant="h4"
        sx={{
          fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
          fontVariantNumeric: 'tabular-nums',
          fontWeight: 700,
          letterSpacing: '-0.02em',
        }}
      >
        {formatMoney(amount, currency)}
      </Typography>
      {subtitle ? (
        <Typography color="text.secondary" sx={{ mt: 0.75, fontSize: '0.8rem' }}>
          {subtitle}
        </Typography>
      ) : null}
      {actions ? (
        <Stack direction="row" spacing={1} flexWrap="wrap" sx={{ mt: 2 }}>
          {actions}
        </Stack>
      ) : null}
    </Box>
  );
}
