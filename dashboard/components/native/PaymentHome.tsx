'use client';

import {
  AccountBalanceWallet,
  ArrowDownward,
  ArrowUpward,
  Payments,
  SouthWest,
} from '@mui/icons-material';
import { Box, Button, LinearProgress, Stack, Typography } from '@mui/material';
import Link from 'next/link';
import type { ReactNode } from 'react';

export function ReadinessMeter({
  tone,
  label,
  detail,
  href,
  actionLabel,
}: {
  tone: 'success' | 'warning' | 'error';
  label: string;
  detail: string;
  href?: string;
  actionLabel?: string;
}) {
  const value = tone === 'success' ? 100 : tone === 'warning' ? 48 : 18;
  const color = tone === 'success' ? 'success' : tone === 'warning' ? 'warning' : 'error';

  return (
    <Box
      sx={{
        p: 2.5,
        borderRadius: 2.5,
        border: '1px solid',
        borderColor: 'divider',
        backgroundImage: (theme) =>
          theme.palette.mode === 'dark'
            ? 'linear-gradient(135deg, rgba(249, 25, 250, 0.12), rgba(51, 29, 51, 0.6))'
            : 'none',
        bgcolor: 'background.paper',
      }}
    >
      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2} alignItems={{ sm: 'center' }}>
        <Box sx={{ flex: 1, minWidth: 0 }}>
          <Typography color="text.secondary" sx={{ fontWeight: 700, letterSpacing: '0.06em' }}>
            PAYMENT READINESS
          </Typography>
          <Typography variant="h6" sx={{ mt: 0.5 }}>
            {label}
          </Typography>
          <Typography color="text.secondary" sx={{ mt: 0.5 }}>
            {detail}
          </Typography>
          <LinearProgress
            variant="determinate"
            value={value}
            color={color}
            sx={{ mt: 1.5, height: 8, borderRadius: 999, bgcolor: 'action.disabledBackground' }}
          />
        </Box>
        {href && actionLabel ? (
          <Button variant="contained" component={Link} href={href}>
            {actionLabel}
          </Button>
        ) : null}
      </Stack>
    </Box>
  );
}

export function MetricTile({
  label,
  value,
  hint,
}: {
  label: string;
  value: string;
  hint?: string;
}) {
  return (
    <Box
      sx={{
        p: 2,
        borderRadius: 2.5,
        border: '1px solid',
        borderColor: 'divider',
        bgcolor: 'background.paper',
        minWidth: 160,
        flex: '1 1 180px',
      }}
    >
      <Typography color="text.secondary" sx={{ fontWeight: 600 }}>
        {label}
      </Typography>
      <Typography
        sx={{
          mt: 1,
          fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
          fontVariantNumeric: 'tabular-nums',
          fontWeight: 700,
          fontSize: '1.25rem',
        }}
      >
        {value}
      </Typography>
      {hint ? (
        <Typography color="text.secondary" sx={{ mt: 0.5 }}>
          {hint}
        </Typography>
      ) : null}
    </Box>
  );
}

function CircleAction({
  label,
  icon,
  disabled,
  onClick,
  href,
}: {
  label: string;
  icon: ReactNode;
  disabled?: boolean;
  onClick?: () => void;
  href?: string;
}) {
  const inner = (
    <Stack alignItems="center" spacing={1} sx={{ minWidth: 76, opacity: disabled ? 0.4 : 1 }}>
      <Box
        sx={{
          width: 56,
          height: 56,
          borderRadius: '9999px',
          display: 'grid',
          placeItems: 'center',
          backgroundImage: 'linear-gradient(135deg, #F919FA, #C026D3)',
          color: '#fff',
        }}
      >
        {icon}
      </Box>
      <Typography sx={{ fontWeight: 600, textAlign: 'center' }}>{label}</Typography>
    </Stack>
  );

  if (href) {
    return (
      <Box
        component={Link}
        href={disabled ? '#' : href}
        aria-disabled={disabled}
        onClick={disabled ? (event) => event.preventDefault() : undefined}
        sx={{ color: 'inherit', textDecoration: 'none' }}
      >
        {inner}
      </Box>
    );
  }

  return (
    <Box
      component="button"
      type="button"
      disabled={disabled}
      onClick={onClick}
      sx={{
        border: 'none',
        background: 'none',
        color: 'inherit',
        cursor: disabled ? 'not-allowed' : 'pointer',
        font: 'inherit',
        p: 0,
      }}
    >
      {inner}
    </Box>
  );
}

export function QuickActions({
  payDisabled,
  moneyDisabled,
  receiveDisabled,
  onCollect,
  onCashOut,
  onReceive,
}: {
  payDisabled?: boolean;
  moneyDisabled?: boolean;
  receiveDisabled?: boolean;
  onCollect: () => void;
  onCashOut: () => void;
  onReceive: () => void;
}) {
  return (
    <Stack direction="row" spacing={2} flexWrap="wrap" useFlexGap justifyContent="flex-start">
      <CircleAction
        label="Pay"
        icon={<ArrowUpward fontSize="small" />}
        href="/platform/move"
        disabled={payDisabled}
      />
      <CircleAction
        label="Collect"
        icon={<ArrowDownward fontSize="small" />}
        onClick={onCollect}
        disabled={moneyDisabled}
      />
      <CircleAction
        label="Add money"
        icon={<Payments fontSize="small" />}
        href="/platform/add-money"
        disabled={moneyDisabled}
      />
      <CircleAction
        label="Cash out"
        icon={<SouthWest fontSize="small" />}
        onClick={onCashOut}
        disabled={payDisabled}
      />
      <CircleAction
        label="Receive"
        icon={<AccountBalanceWallet fontSize="small" />}
        onClick={onReceive}
        disabled={receiveDisabled}
      />
    </Stack>
  );
}
