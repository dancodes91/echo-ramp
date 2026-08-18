'use client';

import type { ReactNode } from 'react';
import { Alert, Button, Card, CardContent, Chip, Stack, Typography } from '@mui/material';
import { useEffect, useState } from 'react';

import { usePlatform } from '@/components/platform/PlatformProvider';
import { getKycStatus, initiateKyc, type KycStatusResult } from '@/lib/platformApi';

export default function YouPage() {
  const { token, session } = usePlatform();
  const [kyc, setKyc] = useState<KycStatusResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!token) {
      return;
    }
    void getKycStatus(token).then(setKyc).catch((err: unknown) => {
      setError(err instanceof Error ? err.message : 'Could not load KYC status');
    });
  }, [token]);

  const start = async () => {
    if (!token) {
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const result = await initiateKyc(token);
      if (result.redirect_url) {
        window.open(result.redirect_url, '_blank', 'noopener,noreferrer');
      }
      setKyc(await getKycStatus(token));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not start verification');
    } finally {
      setBusy(false);
    }
  };

  const status = kyc?.status ?? session?.kyc.status ?? 'pending';

  return (
    <Card>
      <CardContent>
        <Typography variant="h6" sx={{ mb: 2 }}>
          You
        </Typography>
        <Stack spacing={2}>
          <Row label="Session" value={session?.session_id ?? '—'} />
          <Row label="Person KYC">
            <Chip size="small" label={status} color={status === 'approved' ? 'success' : 'warning'} />
          </Row>
          <Row label="Level" value={kyc?.level ?? session?.kyc.level ?? 'basic'} />
          <Typography color="text.secondary" sx={{ fontSize: '0.85rem' }}>
            Passkeys for the Echo wallet are created with Palisade on the Crypto page — not as a
            separate Echo login yet.
          </Typography>
          {status !== 'approved' ? (
            <Button variant="contained" disabled={busy} onClick={() => void start()}>
              Continue verification
            </Button>
          ) : null}
          {error ? <Alert severity="error">{error}</Alert> : null}
        </Stack>
      </CardContent>
    </Card>
  );
}

function Row({
  label,
  value,
  children,
}: {
  label: string;
  value?: string;
  children?: ReactNode;
}) {
  return (
    <Stack direction="row" justifyContent="space-between" alignItems="center">
      <Typography color="text.secondary">{label}</Typography>
      {children ?? <Typography sx={{ fontFamily: 'ui-monospace, monospace' }}>{value}</Typography>}
    </Stack>
  );
}
