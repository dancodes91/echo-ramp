'use client';

import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  Stack,
  Tab,
  Tabs,
  TextField,
  Typography,
} from '@mui/material';
import { useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useState } from 'react';

import { EchoKybPackCard } from '@/components/native/EchoKybPackCard';
import { PageHeader } from '@/components/native/PageHeader';
import { PendingBusinessPanel } from '@/components/native/PendingBusinessPanel';
import { usePlatform } from '@/components/platform/PlatformProvider';
import { LiveStatusChip } from '@/components/system/LiveStatusChip';
import { NotConfiguredState } from '@/components/system/NotConfiguredState';
import { PageSkeleton, QueryState } from '@/components/system/QueryState';
import { useToast } from '@/components/system/ToastProvider';
import {
  acceptPlatformVerificationTos,
  importAveniaKyc,
  initiateKyc,
  startAveniaKyc,
  startOnmetaKyc,
  startPlatformAccountVerification,
} from '@/lib/platformApi';
import {
  useAccountVerification,
  useAveniaKyc,
  useKybPack,
  useOnmetaKyc,
  usePlatformConnections,
  useSumsubKyc,
} from '@/lib/query/hooks';
import { queryKeys } from '@/lib/query/keys';
import { useQueryClient } from '@tanstack/react-query';

export default function VerificationPage() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <VerificationBody />
    </Suspense>
  );
}

function VerificationBody() {
  const searchParams = useSearchParams();
  const focus = searchParams.get('provider');
  const initialTab = focus === 'avenia' || focus === 'onmeta' ? 'rails' : focus ? 'identity' : 'pack';
  const [tab, setTab] = useState(initialTab);

  useEffect(() => {
    if (focus === 'avenia' || focus === 'onmeta') {
      setTab('rails');
    } else if (focus === 'privy' || focus === 'sumsub') {
      setTab('identity');
    }
  }, [focus]);

  return (
    <Stack spacing={3}>
      <PageHeader
        title="Business"
        subtitle="Complete the Rheza pack once. Each rail still has to accept you — a pending Avenia case does not block Honeycoin or Privy."
      />
      <PendingBusinessPanel />
      <Tabs
        value={tab}
        onChange={(_, next: string) => setTab(next)}
        variant="scrollable"
        allowScrollButtonsMobile
      >
        <Tab value="pack" label="Rheza pack" />
        <Tab value="identity" label="Identity" />
        <Tab value="rails" label="Rails" />
      </Tabs>
      {tab === 'pack' ? <EchoKybPackCard /> : null}
      {tab === 'identity' ? (
        <Stack spacing={2}>
          <Alert severity="info">
            Honeycoin does not KYC the end user. Rheza records provider verdicts; it does not approve
            anyone itself. Sumsub is optional when a provider needs it — not the default intake.
          </Alert>
          <Box
            sx={{
              display: 'grid',
              gridTemplateColumns: { xs: '1fr', md: '1fr 1fr' },
              gap: 2,
              alignItems: 'start',
            }}
          >
            <EchoPersonKycCard />
            <PrivyVerificationCard />
          </Box>
        </Stack>
      ) : null}
      {tab === 'rails' ? (
        <Box
          sx={{
            display: 'grid',
            gridTemplateColumns: { xs: '1fr', md: '1fr 1fr' },
            gap: 2,
            alignItems: 'start',
          }}
        >
          <AveniaVerificationCard />
          <OnMetaVerificationCard />
          <Box sx={{ gridColumn: { md: '1 / -1' } }}>
            <ConnectionStatuses />
          </Box>
        </Box>
      ) : null}
    </Stack>
  );
}

function EchoPersonKycCard() {
  const { token, session } = usePlatform();
  const toast = useToast();
  const queryClient = useQueryClient();
  const kycQuery = useSumsubKyc();
  const status = kycQuery.data?.status ?? session?.kyc.status ?? 'not_started';
  const [busy, setBusy] = useState(false);

  const start = async () => {
    if (!token) {
      return;
    }
    setBusy(true);
    try {
      const result = await initiateKyc(token);
      if (result.redirect_url) {
        window.open(result.redirect_url, '_blank', 'noopener,noreferrer');
      }
      await queryClient.invalidateQueries({ queryKey: queryKeys.sumsubKyc });
      toast.success('Rheza person KYC updated');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not start Rheza KYC');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card>
      <CardContent>
        <Stack spacing={1.5}>
          <Stack direction="row" justifyContent="space-between" alignItems="center">
            <Typography variant="h6">Rheza person (Sumsub)</Typography>
            <LiveStatusChip status={status} />
          </Stack>
          <Typography color="text.secondary" sx={{ fontSize: '0.85rem' }}>
            Optional pre-screen for this Rheza user. Corridor KYC is still owned by Avenia, OnMeta,
            or Privy/Bridge. Sumsub is not the default business intake — use the Rheza pack above.
          </Typography>
          <QueryState
            isPending={kycQuery.isPending}
            isError={kycQuery.isError}
            error={kycQuery.error}
            onRetry={() => void kycQuery.refetch()}
          >
            <Typography sx={{ fontSize: '0.9rem' }}>
              Level · {kycQuery.data?.level ?? session?.kyc.level ?? 'basic'}
            </Typography>
          </QueryState>
          {status !== 'approved' ? (
            <Button variant="contained" disabled={busy} onClick={() => void start()}>
              Continue Rheza KYC
            </Button>
          ) : (
            <Alert severity="success">Person KYC is approved for this Rheza user.</Alert>
          )}
        </Stack>
      </CardContent>
    </Card>
  );
}

function PrivyVerificationCard() {
  const { token, activeAccount } = usePlatform();
  const toast = useToast();
  const queryClient = useQueryClient();
  const verification = useAccountVerification();
  const kybPack = useKybPack();
  const [busy, setBusy] = useState(false);
  const [kycEmail, setKycEmail] = useState('');

  useEffect(() => {
    const packed = typeof kybPack.data?.pack.contactEmail === 'string' ? kybPack.data.pack.contactEmail : '';
    if (packed && !kycEmail) {
      setKycEmail(packed);
    }
  }, [kybPack.data, kycEmail]);

  const run = async (kind: 'tos' | 'start') => {
    if (!token || !activeAccount) {
      return;
    }
    const isBusiness =
      verification.data?.subject_type === 'business' || activeAccount.type === 'business';
    if (isBusiness && !kycEmail.trim()) {
      toast.error('Business KYB requires an email so Bridge can send information requests.');
      return;
    }
    const payload = isBusiness
      ? { email: kycEmail.trim(), business_name: activeAccount.display_name }
      : kycEmail.trim()
        ? { email: kycEmail.trim() }
        : {};
    setBusy(true);
    try {
      if (kind === 'tos') {
        await acceptPlatformVerificationTos(token, activeAccount.account_id, payload);
      } else {
        const result = await startPlatformAccountVerification(
          token,
          activeAccount.account_id,
          payload,
        );
        if (result.hosted_url) {
          window.open(result.hosted_url, '_blank', 'noopener,noreferrer');
        }
      }
      await queryClient.invalidateQueries({
        queryKey: queryKeys.accountVerification(activeAccount.account_id),
      });
      toast.success('Privy verification updated');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Privy verification failed');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card>
      <CardContent>
        <Stack spacing={1.5}>
          <Stack direction="row" justifyContent="space-between" alignItems="center">
            <Typography variant="h6">Privy / Bridge</Typography>
            {verification.data ? <LiveStatusChip status={verification.data.status} /> : null}
          </Stack>
          <Typography color="text.secondary" sx={{ fontSize: '0.85rem' }}>
            Required for named deposit accounts, card, and payouts. Rheza stores the verdict and
            granted capabilities, not documents. If the Rheza pack has a contact email we prefill it
            here; Bridge still runs its own hosted KYC/KYB.
          </Typography>
          <QueryState
            isPending={verification.isPending}
            isError={verification.isError}
            error={verification.error}
            onRetry={() => void verification.refetch()}
          >
            {verification.data ? (
              <Stack spacing={1}>
                <Typography sx={{ fontSize: '0.9rem' }}>
                  Subject · {verification.data.subject_type} · provider{' '}
                  {verification.data.provider_status}
                </Typography>
                {verification.data.subject_type === 'business' || activeAccount?.type === 'business' ? (
                  <TextField
                    label="Business email for Bridge KYB"
                    type="email"
                    value={kycEmail}
                    onChange={(event) => setKycEmail(event.target.value)}
                    helperText="Required. Bridge sends requests for information to this address."
                  />
                ) : null}
                {verification.data.outstanding_requirements.length > 0 ? (
                  <Alert severity="info">
                    {verification.data.outstanding_requirements.join(' · ')}
                  </Alert>
                ) : null}
                {verification.data.rejection_reason ? (
                  <Alert severity="warning">{verification.data.rejection_reason}</Alert>
                ) : null}
                {verification.data.hosted_url ? (
                    <Button
                      component="a"
                      href={verification.data.hosted_url}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                    Open hosted flow
                  </Button>
                ) : null}
                <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap>
                  {!verification.data.tos_accepted ? (
                    <Button
                      variant="outlined"
                      disabled={busy}
                      onClick={() => void run('tos')}
                    >
                      Accept terms
                    </Button>
                  ) : null}
                  <Button variant="contained" disabled={busy} onClick={() => void run('start')}>
                    Start or continue
                  </Button>
                </Stack>
              </Stack>
            ) : null}
          </QueryState>
        </Stack>
      </CardContent>
    </Card>
  );
}

function AveniaVerificationCard() {
  const { token, activeAccount, canMoveMoney } = usePlatform();
  const toast = useToast();
  const queryClient = useQueryClient();
  const kyc = useAveniaKyc();
  const [importToken, setImportToken] = useState('');
  const [busy, setBusy] = useState(false);

  const start = async () => {
    if (!token || !activeAccount) {
      return;
    }
    setBusy(true);
    try {
      const next = await startAveniaKyc(token, activeAccount.account_id);
      if (next.hosted_url) {
        window.open(next.hosted_url, '_blank', 'noopener,noreferrer');
      }
      await queryClient.invalidateQueries({
        queryKey: queryKeys.aveniaKyc(activeAccount.account_id),
      });
      toast.success('Avenia KYC started');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Avenia KYC failed');
    } finally {
      setBusy(false);
    }
  };

  const importExisting = async () => {
    if (!token || !activeAccount || !importToken.trim()) {
      return;
    }
    setBusy(true);
    try {
      await importAveniaKyc(token, activeAccount.account_id, importToken.trim());
      await queryClient.invalidateQueries({
        queryKey: queryKeys.aveniaKyc(activeAccount.account_id),
      });
      toast.success('Avenia imported Sumsub token');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Avenia import failed');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card>
      <CardContent>
        <Stack spacing={1.5}>
          <Stack direction="row" justifyContent="space-between" alignItems="center">
            <Typography variant="h6">Avenia (Brazil PIX)</Typography>
            {kyc.data ? <LiveStatusChip status={kyc.data.status} /> : null}
          </Stack>
          <Typography color="text.secondary" sx={{ fontSize: '0.85rem' }}>
            One INDIVIDUAL subaccount per Rheza account. Required before PIX tickets. Quotes last 15
            seconds after you are approved. Hosted Level-1 stays required. Importing a Sumsub share
            token is optional and a 200 from import is not an approval.
          </Typography>
          <QueryState
            isPending={kyc.isPending}
            isError={kyc.isError}
            error={kyc.error}
            onRetry={() => void kyc.refetch()}
          >
            {kyc.data ? (
              <Stack spacing={1}>
                {kyc.data.sub_account_id ? (
                  <Typography sx={{ fontSize: '0.9rem' }}>
                    Subaccount · {kyc.data.sub_account_id}
                  </Typography>
                ) : null}
                {kyc.data.outstanding_requirements.length > 0 ? (
                  <Alert severity="info">{kyc.data.outstanding_requirements.join(' · ')}</Alert>
                ) : null}
                {kyc.data.rejection_reason ? (
                  <Alert severity="warning">{kyc.data.rejection_reason}</Alert>
                ) : null}
                {kyc.data.hosted_url ? (
                    <Button
                      component="a"
                      href={kyc.data.hosted_url}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                    Open Avenia KYC
                  </Button>
                ) : null}
              </Stack>
            ) : null}
          </QueryState>
          <Button
            variant="contained"
            disabled={busy || !canMoveMoney}
            onClick={() => void start()}
          >
            Start Avenia KYC
          </Button>
          <TextField
            label="Sumsub import token"
            value={importToken}
            onChange={(event) => setImportToken(event.target.value)}
          />
          <Button
            variant="text"
            disabled={busy || !canMoveMoney || !importToken.trim()}
            onClick={() => void importExisting()}
          >
            Import existing Sumsub token
          </Button>
        </Stack>
      </CardContent>
    </Card>
  );
}

function OnMetaVerificationCard() {
  const { token, activeAccount, canMoveMoney } = usePlatform();
  const toast = useToast();
  const queryClient = useQueryClient();
  const kyc = useOnmetaKyc();
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (kyc.data?.email) {
      setEmail(kyc.data.email);
    }
  }, [kyc.data?.email]);

  const start = async () => {
    if (!token || !activeAccount || !email.trim()) {
      return;
    }
    setBusy(true);
    try {
      const next = await startOnmetaKyc(token, activeAccount.account_id, { email: email.trim() });
      if (next.hosted_url) {
        window.open(next.hosted_url, '_blank', 'noopener,noreferrer');
      }
      await queryClient.invalidateQueries({
        queryKey: queryKeys.onmetaKyc(activeAccount.account_id),
      });
      toast.success('OnMeta KYC started');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'OnMeta KYC failed');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card>
      <CardContent>
        <Stack spacing={1.5}>
          <Stack direction="row" justifyContent="space-between" alignItems="center">
            <Typography variant="h6">OnMeta (India INR)</Typography>
            {kyc.data ? <LiveStatusChip status={kyc.data.status} /> : null}
          </Stack>
          <Typography color="text.secondary" sx={{ fontSize: '0.85rem' }}>
            OnMeta identifies the user by email (PAN / Aadhaar / liveness in their widget). Basic
            KYC is typically ₹100,000 per transaction and ₹20,000 per day. Rheza prefills the email
            from the business pack when we already have it; OnMeta still owns the hosted check.
          </Typography>
          <QueryState
            isPending={kyc.isPending}
            isError={kyc.isError}
            error={kyc.error}
            onRetry={() => void kyc.refetch()}
          >
            {kyc.data ? (
              <Stack spacing={1}>
                {kyc.data.outstanding_requirements.length > 0 ? (
                  <Alert severity="info">{kyc.data.outstanding_requirements.join(' · ')}</Alert>
                ) : null}
                {kyc.data.rejection_reason ? (
                  <Alert severity="warning">{kyc.data.rejection_reason}</Alert>
                ) : null}
                {kyc.data.hosted_url ? (
                    <Button
                      component="a"
                      href={kyc.data.hosted_url}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                    Open OnMeta widget
                  </Button>
                ) : null}
              </Stack>
            ) : null}
          </QueryState>
          <TextField
            label="Email for OnMeta KYC"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
          />
          <Button
            variant="contained"
            disabled={busy || !canMoveMoney || !email.trim()}
            onClick={() => void start()}
          >
            Start OnMeta KYC
          </Button>
        </Stack>
      </CardContent>
    </Card>
  );
}

function ConnectionStatuses() {
  const connectionsQuery = usePlatformConnections();
  const kycConnections = (connectionsQuery.data?.connections ?? []).filter(
    (row) => row.capability === 'kyc',
  );

  return (
    <Card>
      <CardContent>
        <Typography variant="h6" sx={{ mb: 1.5 }}>
          Connection KYC states
        </Typography>
        <QueryState
          isPending={connectionsQuery.isPending}
          isError={connectionsQuery.isError}
          error={connectionsQuery.error}
          onRetry={() => void connectionsQuery.refetch()}
          isEmpty={kycConnections.length === 0}
          emptyTitle="No KYC connections listed"
        >
          <Stack spacing={1.25}>
            {kycConnections.map((row) => (
              <Stack
                key={`${row.provider}:${row.capability}`}
                direction="row"
                justifyContent="space-between"
                alignItems="center"
                spacing={2}
              >
                <Typography sx={{ fontSize: '0.9rem' }}>{row.display_name}</Typography>
                <LiveStatusChip status={row.verification_status || row.status} />
              </Stack>
            ))}
          </Stack>
        </QueryState>
        <NotConfiguredState
          title="Honeycoin has no end-user KYC"
          description="Africa corridor identity is not collected by Honeycoin. Use Privy, Avenia, or OnMeta for the rails that require it."
        />
      </CardContent>
    </Card>
  );
}
