'use client';

import ExpandMoreIcon from '@mui/icons-material/ExpandMore';
import {
  Accordion,
  AccordionDetails,
  AccordionSummary,
  Alert,
  Button,
  Card,
  CardContent,
  Chip,
  Stack,
  Typography,
} from '@mui/material';
import Link from 'next/link';
import { useEffect, useState, type ReactNode } from 'react';

import { Callout } from '@/components/native/Callout';
import { PageHeader } from '@/components/native/PageHeader';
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
    void getKycStatus(token)
      .then(setKyc)
      .catch((err: unknown) => {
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
    <Stack spacing={3}>
      <PageHeader title="You" subtitle="Identity and verification for this Rheza person" />

      <Card>
        <CardContent>
          <Stack spacing={2}>
            <Row label="Email">
              <Typography color="text.secondary" sx={{ fontSize: '0.9rem' }}>
                Sign-in email is the one you used for this account
              </Typography>
            </Row>
            <Row label="Identity check">
              <Chip
                size="small"
                label={status.replace(/_/g, ' ')}
                color={status === 'approved' ? 'success' : 'warning'}
              />
            </Row>
            <Row label="Level" value={kyc?.level ?? session?.kyc.level ?? 'basic'} />
            <Typography color="text.secondary" sx={{ fontSize: '0.85rem' }}>
              Account setup is on <Link href="/platform/crypto">Account</Link>. Business details, the
              named account, and last-mile tools are on{' '}
              <Link href="/platform/verification">Business</Link>.
            </Typography>
            {status !== 'approved' ? (
              <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap>
                <Button variant="contained" disabled={busy} onClick={() => void start()}>
                  Continue identity check
                </Button>
                <Button variant="outlined" component={Link} href="/platform/verification">
                  Open Business
                </Button>
              </Stack>
            ) : (
              <Callout tone="success">Identity verified. You can open cash and business accounts.</Callout>
            )}
            {error ? <Alert severity="error">{error}</Alert> : null}
          </Stack>
        </CardContent>
      </Card>

      <Accordion
        disableGutters
        elevation={0}
        sx={{ border: '1px solid', borderColor: 'divider', borderRadius: 2 }}
      >
        <AccordionSummary expandIcon={<ExpandMoreIcon />}>
          <Typography color="text.secondary" sx={{ fontSize: '0.85rem' }}>
            Developer details
          </Typography>
        </AccordionSummary>
        <AccordionDetails>
          <Row label="Session id" value={session?.session_id ?? '—'} />
        </AccordionDetails>
      </Accordion>
    </Stack>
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
    <Stack direction="row" justifyContent="space-between" alignItems="center" spacing={2}>
      <Typography color="text.secondary">{label}</Typography>
      {children ?? (
        <Typography sx={{ fontFamily: 'ui-monospace, monospace', wordBreak: 'break-all' }}>
          {value}
        </Typography>
      )}
    </Stack>
  );
}
