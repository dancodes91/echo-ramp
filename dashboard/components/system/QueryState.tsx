'use client';

import { Alert, AlertTitle, Box, Button, Skeleton, Stack } from '@mui/material';
import type { ReactNode } from 'react';

import { EmptyState } from '@/components/native/MoneyHero';

export function CardSkeleton({ rows = 4 }: { rows?: number }) {
  return (
    <Stack spacing={1.25}>
      <Skeleton variant="rounded" height={28} width="40%" />
      {Array.from({ length: rows }, (_, index) => (
        <Skeleton key={index} variant="rounded" height={52} />
      ))}
    </Stack>
  );
}

export function PageSkeleton() {
  return (
    <Stack spacing={3}>
      <Skeleton variant="rounded" height={36} width="30%" />
      <Stack direction={{ xs: 'column', md: 'row' }} spacing={2}>
        <Skeleton variant="rounded" height={160} sx={{ flex: 1 }} />
        <Skeleton variant="rounded" height={160} sx={{ flex: 1 }} />
      </Stack>
      <Skeleton variant="rounded" height={280} />
    </Stack>
  );
}

export function QueryState({
  isPending,
  isError,
  error,
  onRetry,
  isEmpty,
  emptyTitle,
  emptyDescription,
  emptyAction,
  skeleton,
  children,
}: {
  isPending: boolean;
  isError: boolean;
  error?: unknown;
  onRetry?: () => void;
  isEmpty?: boolean;
  emptyTitle?: string;
  emptyDescription?: string;
  emptyAction?: ReactNode;
  skeleton?: ReactNode;
  children: ReactNode;
}) {
  if (isPending) {
    return <>{skeleton ?? <CardSkeleton />}</>;
  }
  if (isError) {
    const message = error instanceof Error ? error.message : 'Could not load this data';
    return (
      <Alert
        severity="error"
        action={
          onRetry ? (
            <Button color="inherit" size="small" onClick={onRetry}>
              Retry
            </Button>
          ) : undefined
        }
      >
        <AlertTitle>Could not load</AlertTitle>
        {message}
      </Alert>
    );
  }
  if (isEmpty) {
    return (
      <Box>
        <EmptyState title={emptyTitle ?? 'Nothing here yet'} description={emptyDescription} />
        {emptyAction}
      </Box>
    );
  }
  return <>{children}</>;
}
