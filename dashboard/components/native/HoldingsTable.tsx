'use client';

import type { ReactNode } from 'react';
import { Box, Card, CardContent, Stack, Typography } from '@mui/material';

export interface AccountBreakdownRow {
  label: string;
  value: string;
}

export function AccountBreakdown({
  rows,
  footer,
  empty = false,
}: {
  rows: AccountBreakdownRow[];
  footer?: ReactNode;
  empty?: boolean;
}) {
  return (
    <Card>
      <CardContent sx={{ py: 1.5, px: { xs: 2.5, sm: 3 } }}>
        {empty ? (
          <Typography color="text.secondary" sx={{ py: 2, fontSize: '0.85rem' }}>
            No payments yet.
          </Typography>
        ) : (
          <Stack>
            {rows.map((row, index) => (
              <Stack
                key={row.label}
                direction="row"
                justifyContent="space-between"
                alignItems="center"
                sx={{
                  py: 1.5,
                  borderBottom: index < rows.length - 1 || footer ? '1px solid' : 'none',
                  borderColor: 'divider',
                }}
              >
                <Typography sx={{ fontWeight: 700, fontSize: '0.9rem' }}>{row.label}</Typography>
                <Typography
                  sx={{
                    fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
                    fontVariantNumeric: 'tabular-nums',
                    fontWeight: 700,
                    fontSize: '0.95rem',
                  }}
                >
                  {row.value}
                </Typography>
              </Stack>
            ))}
          </Stack>
        )}
        {footer}
      </CardContent>
    </Card>
  );
}
