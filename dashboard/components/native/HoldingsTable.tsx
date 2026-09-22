'use client';

import type { ReactNode } from 'react';
import { Box, Card, CardContent, Link as MuiLink, Stack, Typography } from '@mui/material';

import { ChainIcon, TokenWithChainIcon } from '@/components/native/CryptoIcons';
import { chainNetworkLabel, explorerAddressUrl } from '@/lib/explorer';
import { displayAmount } from '@/lib/holdings';
import { shortAddress, type PlatformTokenBalance } from '@/lib/platformApi';

function HoldingRow({ row }: { row: PlatformTokenBalance }) {
  const network = chainNetworkLabel(row.chain);
  const explorer = explorerAddressUrl(row.chain, row.wallet_address);
  return (
    <Stack direction="row" spacing={1.5} alignItems="center" sx={{ py: 1.5, minWidth: 0 }}>
      <TokenWithChainIcon asset={row.asset} chain={row.chain} size={36} chainSize={14} />
      <Box sx={{ minWidth: 0, flex: 1 }}>
        <Typography sx={{ fontWeight: 700, fontSize: '0.9rem', lineHeight: 1.2 }}>{row.asset}</Typography>
        <Stack direction="row" spacing={0.75} alignItems="center" sx={{ mt: 0.25, minWidth: 0 }}>
          <ChainIcon chain={row.chain} size={14} />
          <Typography
            color="text.secondary"
            sx={{ fontSize: '0.75rem', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
          >
            {network}
          </Typography>
        </Stack>
      </Box>
      <Stack alignItems="flex-end" spacing={0.25} sx={{ flexShrink: 0 }}>
        <Typography
          sx={{
            fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
            fontVariantNumeric: 'tabular-nums',
            fontWeight: 700,
            fontSize: '0.95rem',
          }}
        >
          {displayAmount(row)}
        </Typography>
        {explorer ? (
          <MuiLink
            href={explorer}
            target="_blank"
            rel="noopener noreferrer"
            underline="hover"
            sx={{ fontSize: '0.7rem', fontWeight: 650 }}
          >
            {shortAddress(row.wallet_address, 4)}
          </MuiLink>
        ) : (
          <Typography color="text.secondary" sx={{ fontSize: '0.7rem', fontFamily: 'ui-monospace, monospace' }}>
            {shortAddress(row.wallet_address, 4)}
          </Typography>
        )}
      </Stack>
    </Stack>
  );
}

export function HoldingsTable({
  holdings,
  footer,
}: {
  holdings: PlatformTokenBalance[];
  footer?: ReactNode;
}) {
  return (
    <Card>
      <CardContent sx={{ py: 1.5, px: { xs: 2.5, sm: 3 } }}>
        {holdings.length === 0 ? (
          <Typography color="text.secondary" sx={{ py: 2, fontSize: '0.85rem' }}>
            No tokens on this filter.
          </Typography>
        ) : (
          <Stack>
            {holdings.map((row, index) => (
              <Box
                key={`${row.wallet_id}:${row.chain}:${row.token}:${row.asset}`}
                sx={{
                  borderBottom: index < holdings.length - 1 || footer ? '1px solid' : 'none',
                  borderColor: 'divider',
                }}
              >
                <HoldingRow row={row} />
              </Box>
            ))}
          </Stack>
        )}
        {footer}
      </CardContent>
    </Card>
  );
}
