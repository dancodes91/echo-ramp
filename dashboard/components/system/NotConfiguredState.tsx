'use client';

import { Box, Stack, Typography } from '@mui/material';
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
    <Box
      sx={{
        p: 3.25,
        borderRadius: 1,
        border: '1px solid',
        borderColor: 'divider',
        bgcolor: 'background.paper',
        maxWidth: 480,
      }}
    >
      <Stack spacing={1.25} alignItems="flex-start">
        <Typography sx={{ fontWeight: 700, fontSize: '1.1rem' }}>{title}</Typography>
        <Typography color="text.secondary" sx={{ fontSize: '0.9rem', lineHeight: 1.5 }}>
          {description}
        </Typography>
        {action}
      </Stack>
    </Box>
  );
}
