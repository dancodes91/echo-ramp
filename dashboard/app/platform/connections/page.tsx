'use client';

import { Alert, Button, Card, CardContent, Stack, TextField, Typography } from '@mui/material';
import Link from 'next/link';
import { useEffect, useState } from 'react';

import { PageHeader } from '@/components/native/PageHeader';
import { PendingBusinessPanel } from '@/components/native/PendingBusinessPanel';
import { usePlatform } from '@/components/platform/PlatformProvider';
import {
  listPlatformConnections,
  openPlatformConnection,
  type PlatformConnection,
} from '@/lib/platformApi';

export default function ConnectionsPage() {
  const { token, activeAccount, canMoveMoney } = usePlatform();
  const [connections, setConnections] = useState<PlatformConnection[]>([]);
  const [email, setEmail] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const accountId = activeAccount?.account_id ?? null;

  const load = async () => {
    if (!token || !accountId) {
      return;
    }
    const result = await listPlatformConnections(token, accountId);
    setConnections(result.connections);
  };

  useEffect(() => {
    void load().catch((err: unknown) => {
      setError(err instanceof Error ? err.message : 'Could not load connections');
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token, accountId]);

  const onOpen = async (connection: PlatformConnection) => {
    if (!token || !accountId) {
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await openPlatformConnection(token, accountId, {
        provider: connection.provider,
        capability: connection.capability,
        email: connection.provider === 'onmeta' ? email.trim() || undefined : undefined,
      });
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not open connection');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Stack spacing={3}>
      <PageHeader
        title="Connections"
        subtitle="Each provider and capability stands alone. A pending rail never disables a working one."
      />
      <PendingBusinessPanel />
      {error ? <Alert severity="error">{error}</Alert> : null}
      <TextField
        label="Email for OnMeta KYC"
        value={email}
        onChange={(event) => setEmail(event.target.value)}
        helperText="Required only when opening the OnMeta verification connection"
      />
      {connections.map((connection) => (
        <Card key={`${connection.provider}:${connection.capability}`}>
          <CardContent>
            <Stack spacing={1}>
              <Typography variant="h6">
                {connection.display_name} · {connection.capability.replaceAll('_', ' ')}
              </Typography>
              <Typography color="text.secondary" sx={{ fontSize: '0.85rem' }}>
                {connection.region} · {connection.status} · fee {connection.fee_band}
              </Typography>
              <Typography sx={{ fontSize: '0.9rem' }}>{connection.description}</Typography>
              {connection.outstanding_requirements.length > 0 ? (
                <Alert severity="info">{connection.outstanding_requirements.join(' · ')}</Alert>
              ) : null}
              <Stack direction="row" spacing={1}>
                <Button
                  size="small"
                  variant="outlined"
                  disabled={busy || !canMoveMoney || connection.status === 'coming_soon'}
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
    </Stack>
  );
}
