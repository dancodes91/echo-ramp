'use client';

import { Alert, Button, Stack, Typography } from '@mui/material';
import type { ReactNode } from 'react';

export function NotConfiguredState({
  title,
  description,
  action,
}: {
  title: string;
  description: string;
  action?: ReactNode;
}) {
  return (
    <Alert severity="info">
      <Stack spacing={1}>
        <Typography sx={{ fontWeight: 700 }}>{title}</Typography>
        <Typography sx={{ fontSize: '0.9rem' }}>{description}</Typography>
        {action ?? (
          <Button size="small" variant="outlined" disabled>
            Not configured on this deployment
          </Button>
        )}
      </Stack>
    </Alert>
  );
}
