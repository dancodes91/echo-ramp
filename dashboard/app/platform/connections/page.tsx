'use client';

import { Box, Button, Stack, TextField, Typography } from '@mui/material';
import Link from 'next/link';
import { useState } from 'react';

import { Callout } from '@/components/native/Callout';
import { CatalogCard } from '@/components/native/CatalogCard';
import { PageHeader } from '@/components/native/PageHeader';
import { PendingBusinessPanel } from '@/components/native/PendingBusinessPanel';
import { usePlatform } from '@/components/platform/PlatformProvider';
import { LiveStatusChip } from '@/components/system/LiveStatusChip';
import { QueryState } from '@/components/system/QueryState';
import { useToast } from '@/components/system/ToastProvider';
import { useOpenConnection, usePlatformConnections } from '@/lib/query/hooks';
import type { PlatformConnection } from '@/lib/platformApi';

export default function ConnectionsPage() {
  const { canMoveMoney } = usePlatform();
  const toast = useToast();
  const [email, setEmail] = useState('');
  const connectionsQuery = usePlatformConnections();
  const openConnection = useOpenConnection();
  const connections = connectionsQuery.data?.connections ?? [];

  const onOpen = async (connection: PlatformConnection) => {
    try {
      await openConnection.mutateAsync({
        provider: connection.provider,
        capability: connection.capability,
        email: connection.provider === 'onmeta' ? email.trim() || undefined : undefined,
      });
      toast.success(`${connection.display_name} opened`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not open connection');
    }
  };

  return (
    <Stack spacing={3}>
      <PageHeader
        title="Connections"
        subtitle="Each provider and capability stands alone. A pending rail never disables a working one."
      />
      <PendingBusinessPanel />
      <QueryState
        isPending={connectionsQuery.isPending}
        isError={connectionsQuery.isError}
        error={connectionsQuery.error}
        onRetry={() => void connectionsQuery.refetch()}
        isEmpty={connections.length === 0}
        emptyTitle="No connections listed"
        emptyDescription="The hub catalog should always list rails. Retry if this is empty."
      >
        <Box
          sx={{
            display: 'grid',
            gridTemplateColumns: { xs: '1fr', md: '1fr 1fr' },
            gap: 2,
          }}
        >
          {connections.map((connection) => (
            <CatalogCard
              key={`${connection.provider}:${connection.capability}`}
              preview={
                <LiveStatusChip status={connection.status} />
              }
              title={`${connection.display_name} · ${connection.capability.replaceAll('_', ' ')}`}
              body={connection.description}
              meta={
                <Stack spacing={0.5}>
                  <Typography color="text.secondary" sx={{ fontSize: '0.8rem' }}>
                    {connection.region} · fee {connection.fee_band}
                  </Typography>
                  {connection.outstanding_requirements.length > 0 ? (
                    <Callout tone="info">{connection.outstanding_requirements.join(' · ')}</Callout>
                  ) : null}
                  {connection.provider === 'onmeta' ? (
                    <TextField
                      label="Email for OnMeta KYC"
                      type="email"
                      value={email}
                      onChange={(event) => setEmail(event.target.value)}
                      helperText="Required when opening the OnMeta verification connection"
                    />
                  ) : null}
                </Stack>
              }
              action={
                <Stack direction="row" spacing={1}>
                  <Button
                    variant="contained"
                    disabled={
                      openConnection.isPending || !canMoveMoney || connection.status === 'coming_soon'
                    }
                    onClick={() => void onOpen(connection)}
                  >
                    Open
                  </Button>
                  <Button variant="text" component={Link} href={connection.href}>
                    Continue
                  </Button>
                </Stack>
              }
            />
          ))}
        </Box>
      </QueryState>
    </Stack>
  );
}
