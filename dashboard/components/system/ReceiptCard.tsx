'use client';

import ContentCopyIcon from '@mui/icons-material/ContentCopy';
import OpenInNewIcon from '@mui/icons-material/OpenInNew';
import {
  Alert,
  Button,
  Card,
  CardContent,
  Link as MuiLink,
  IconButton,
  Stack,
  Typography,
} from '@mui/material';
import type { ReactNode } from 'react';

import { LiveStatusChip } from '@/components/system/LiveStatusChip';
import { copyText } from '@/lib/platformApi';
import { isInFlightStatus } from '@/lib/query/inFlight';

export interface ReceiptRow {
  label: string;
  value: string;
  copy?: boolean;
  href?: string | null;
}

export function ReceiptCard({
  title,
  status,
  rows,
  explorerUrl,
  footer,
}: {
  title: string;
  status: string;
  rows: readonly ReceiptRow[];
  explorerUrl?: string | null;
  footer?: ReactNode;
}) {
  return (
    <Card variant="outlined">
      <CardContent>
        <Stack spacing={1.5}>
          <Stack direction="row" justifyContent="space-between" alignItems="center" spacing={1}>
            <Typography variant="h6">{title}</Typography>
            <LiveStatusChip status={status} />
          </Stack>
          {rows
            .filter((row) => row.value.trim().length > 0)
            .map((row) => (
              <Stack
                key={row.label}
                direction="row"
                justifyContent="space-between"
                alignItems="flex-start"
                spacing={2}
              >
                <Typography color="text.secondary" sx={{ fontSize: '0.85rem' }}>
                  {row.label}
                </Typography>
                <Stack direction="row" spacing={0.5} alignItems="center" sx={{ minWidth: 0 }}>
                  {row.href ? (
                    <MuiLink
                      href={row.href}
                      target="_blank"
                      rel="noopener noreferrer"
                      sx={{ fontSize: '0.85rem', fontWeight: 650, wordBreak: 'break-all' }}
                    >
                      {row.value}
                    </MuiLink>
                  ) : (
                    <Typography
                      sx={{
                        fontSize: '0.85rem',
                        fontWeight: 650,
                        textAlign: 'right',
                        wordBreak: 'break-all',
                        fontFamily: row.copy ? 'ui-monospace, monospace' : undefined,
                      }}
                    >
                      {row.value}
                    </Typography>
                  )}
                  {row.copy ? (
                    <IconButton
                      size="small"
                      aria-label={`Copy ${row.label}`}
                      onClick={() => void copyText(row.value)}
                    >
                      <ContentCopyIcon fontSize="inherit" />
                    </IconButton>
                  ) : null}
                </Stack>
              </Stack>
            ))}
          {explorerUrl ? (
            <Button
              component={MuiLink}
              href={explorerUrl}
              target="_blank"
              rel="noopener noreferrer"
              startIcon={<OpenInNewIcon />}
              size="small"
            >
              View settlement record
            </Button>
          ) : null}
          {isInFlightStatus(status) ? (
            <Alert severity="info">
              This movement is still in progress. Status refreshes every few seconds while it is
              open.
            </Alert>
          ) : null}
          {footer}
        </Stack>
      </CardContent>
    </Card>
  );
}
