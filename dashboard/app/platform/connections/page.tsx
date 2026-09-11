'use client';

import { Alert, Button, Card, CardContent, Stack, TextField, Typography } from '@mui/material';
import Link from 'next/link';
import { useState } from 'react';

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
      <TextField
        label="Email for OnMeta KYC"
        value={email}
        onChange={(event) => setEmail(event.target.value)}
        helperText="Required only when opening the OnMeta verification connection"
      />
      <QueryState
        isPending={connectionsQuery.isPending}
        isError={connectionsQuery.isError}
        error={connectionsQuery.error}
        onRetry={() => void connectionsQuery.refetch()}
        isEmpty={connections.length === 0}
        emptyTitle="No connections listed"
        emptyDescription="The hub catalog should always list rails. Retry if this is empty."
      >
        {connections.map((connection) => (
          <Card key={`${connection.provider}:${connection.capability}`}>
            <CardContent>
              <Stack spacing={1}>
                <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap" useFlexGap>
                  <Typography variant="h6">
                    {connection.display_name} · {connection.capability.replaceAll('_', ' ')}
                  </Typography>
                  <LiveStatusChip status={connection.status} />
                </Stack>
                <Typography color="text.secondary" sx={{ fontSize: '0.85rem' }}>
                  {connection.region} · fee {connection.fee_band}
                </Typography>
                <Typography sx={{ fontSize: '0.9rem' }}>{connection.description}</Typography>
                {connection.outstanding_requirements.length > 0 ? (
                  <Alert severity="info">{connection.outstanding_requirements.join(' · ')}</Alert>
                ) : null}
                <Stack direction="row" spacing={1}>
                  <Button
                    size="small"
                    variant="outlined"
                    disabled={
                      openConnection.isPending || !canMoveMoney || connection.status === 'coming_soon'
                    }
                    onClick={() => void onOpen(connection)}
                  >
                    Open
                  </Button>
                  <Button size="small" component={Link} href={connection.href}>
                    Continue
                  </Button>
                </Stack>
              </Stack>
            </CardContent>
          </Card>
        ))}
      </QueryState>
    </Stack>
  );
}
