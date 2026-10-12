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
import { portalFeeLabel, portalGroup, portalOffering } from '@/lib/portal-language';
import { firstDenialMessage } from '@/lib/account-capabilities';

export default function ConnectionsPage() {
  const { capabilities, can } = usePlatform();
  const connectDecision = capabilities?.capabilities['setup.fiat_provider'] ?? {
    allowed: false,
    denial_codes: ['account_not_active'],
  };
  const canConnect = can('setup.fiat_provider');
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
      toast.success(`${portalOffering(connection.provider, connection.capability).title} opened`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not open connection');
    }
  };

  return (
    <Stack spacing={3}>
      <PageHeader
        title="Connections"
        subtitle="Named accounts and last-mile tools. A pending method does not block another."
      />
      <PendingBusinessPanel />
      <QueryState
        isPending={connectionsQuery.isPending}
        isError={connectionsQuery.isError}
        error={connectionsQuery.error}
        onRetry={() => void connectionsQuery.refetch()}
        isEmpty={connections.length === 0}
        emptyTitle="No connections listed"
        emptyDescription="Named accounts and last-mile tools should be listed here. Retry if this is empty."
      >
        <Stack spacing={3}>
          <ConnectionGroup
            title="Named account"
            connections={connections.filter((row) => portalGroup(row.provider) === 'named')}
            email={email}
            setEmail={setEmail}
            canConnect={canConnect}
            denial={firstDenialMessage(connectDecision)}
            pending={openConnection.isPending}
            onOpen={(connection) => void onOpen(connection)}
          />
          <ConnectionGroup
            title="Last-mile tools"
            connections={connections.filter((row) => portalGroup(row.provider) === 'last_mile')}
            email={email}
            setEmail={setEmail}
            canConnect={canConnect}
            denial={firstDenialMessage(connectDecision)}
            pending={openConnection.isPending}
            onOpen={(connection) => void onOpen(connection)}
          />
        </Stack>
      </QueryState>
    </Stack>
  );
}

function ConnectionGroup({
  title,
  connections,
  email,
  setEmail,
  canConnect,
  denial,
  pending,
  onOpen,
}: {
  title: string;
  connections: PlatformConnection[];
  email: string;
  setEmail: (value: string) => void;
  canConnect: boolean;
  denial: string | null;
  pending: boolean;
  onOpen: (connection: PlatformConnection) => void;
}) {
  if (connections.length === 0) {
    return null;
  }
  return (
    <Stack spacing={1.5}>
      <Typography sx={{ fontWeight: 700 }}>{title}</Typography>
      <Box
        sx={{
          display: 'grid',
          gridTemplateColumns: { xs: '1fr', md: '1fr 1fr' },
          gap: 2,
        }}
      >
        {connections.map((connection) => {
          const copy = portalOffering(connection.provider, connection.capability);
          return (
            <CatalogCard
              key={`${connection.provider}:${connection.capability}`}
              preview={<LiveStatusChip status={connection.status} />}
              title={`${copy.title} · ${copy.method}`}
              body={copy.description}
              meta={
                <Stack spacing={0.5}>
                  <Typography color="text.secondary" sx={{ fontSize: '0.8rem' }}>
                    {copy.hint} · fee {portalFeeLabel(connection.fee_band)}
                  </Typography>
                  {connection.outstanding_requirements.length > 0 ? (
                    <Callout tone="info">{connection.outstanding_requirements.join(' · ')}</Callout>
                  ) : null}
                  {!canConnect && denial ? <Callout tone="warning">{denial}</Callout> : null}
                  {connection.provider === 'onmeta' && connection.capability === 'kyc' ? (
                    <TextField
                      label="Email for India"
                      type="email"
                      value={email}
                      onChange={(event) => setEmail(event.target.value)}
                      helperText="Required when opening the India identity check"
                    />
                  ) : null}
                </Stack>
              }
              action={
                <Stack direction="row" spacing={1}>
                  <Button
                    variant="contained"
                    disabled={pending || !canConnect || connection.status === 'coming_soon'}
                    onClick={() => onOpen(connection)}
                  >
                    Open
                  </Button>
                  <Button variant="text" component={Link} href={connection.href}>
                    Continue
                  </Button>
                </Stack>
              }
            />
          );
        })}
      </Box>
    </Stack>
  );
}
