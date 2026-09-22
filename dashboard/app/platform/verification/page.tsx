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
import { Suspense, useEffect, useState, type ReactNode } from 'react';

import { EchoKybPackCard } from '@/components/native/EchoKybPackCard';
import { Callout } from '@/components/native/Callout';
import { PageHeader } from '@/components/native/PageHeader';
import { PendingBusinessPanel } from '@/components/native/PendingBusinessPanel';
import { usePlatform } from '@/components/platform/PlatformProvider';
import { LiveStatusChip } from '@/components/system/LiveStatusChip';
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
        sx={{
          minHeight: 44,
          borderBottom: '1px solid',
          borderColor: 'divider',
        }}
      >
        <Tab value="pack" label="Rheza pack" />
        <Tab value="identity" label="Identity" />
        <Tab value="rails" label="Rails" />
      </Tabs>
      {tab === 'pack' ? <EchoKybPackCard /> : null}
      {tab === 'identity' ? (
        <Box
          sx={{
            display: 'grid',
            gridTemplateColumns: { xs: '1fr', md: '1fr 1fr' },
            gap: 2,
            alignItems: 'stretch',
          }}
        >
          <EchoPersonKycCard />
          <PrivyVerificationCard />
        </Box>
      ) : null}
      {tab === 'rails' ? (
        <Stack spacing={2}>
          <Box
            sx={{
              display: 'grid',
              gridTemplateColumns: { xs: '1fr', md: '1fr 1fr' },
              gap: 2,
              alignItems: 'stretch',
            }}
          >
            <AveniaVerificationCard />
            <OnMetaVerificationCard />
          </Box>
          <ConnectionStatuses />
        </Stack>
      ) : null}
    </Stack>
  );
}

function VerifyCard({
  title,
  summary,
  status,
  children,
  actions,
}: {
  title: string;
  summary: string;
  status?: string | null;
  children?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <Card sx={{ height: '100%' }}>
      <CardContent>
        <Stack spacing={2} sx={{ height: '100%' }}>
          <Stack direction="row" justifyContent="space-between" alignItems="flex-start" spacing={1.5}>
            <Box sx={{ minWidth: 0 }}>
              <Typography sx={{ fontWeight: 700 }}>{title}</Typography>
              <Typography color="text.secondary" sx={{ mt: 0.5, fontSize: '0.85rem', lineHeight: 1.5 }}>
                {summary}
              </Typography>
            </Box>
            {status ? <LiveStatusChip status={status} /> : null}
          </Stack>
          {children ? <Box sx={{ flex: 1, minWidth: 0 }}>{children}</Box> : null}
          {actions}
        </Stack>
      </CardContent>
    </Card>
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
    <VerifyCard
      title="Rheza person"
      summary="Optional Sumsub pre-screen for this user. Corridor KYC still belongs to Avenia, OnMeta, or Privy."
      status={status}
      actions={
        status !== 'approved' ? (
          <Button variant="contained" disabled={busy} onClick={() => void start()}>
            Continue Rheza KYC
          </Button>
        ) : (
          <Callout tone="success">Person KYC is approved for this Rheza user.</Callout>
        )
      }
    >
      <QueryState
        isPending={kycQuery.isPending}
        isError={kycQuery.isError}
        error={kycQuery.error}
        onRetry={() => void kycQuery.refetch()}
      >
        <Typography color="text.secondary" sx={{ fontSize: '0.85rem' }}>
          Level · {kycQuery.data?.level ?? session?.kyc.level ?? 'basic'}
        </Typography>
      </QueryState>
    </VerifyCard>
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
    <VerifyCard
      title="Privy / Bridge"
      summary="Needed for named deposits, card, and payouts. Rheza stores the verdict, not documents."
      status={verification.data?.status}
      actions={
        verification.data ? (
          <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap>
            {verification.data.hosted_url ? (
              <Button
                component="a"
                href={verification.data.hosted_url}
                target="_blank"
                rel="noopener noreferrer"
                variant="outlined"
              >
                Open hosted flow
              </Button>
            ) : null}
            {!verification.data.tos_accepted ? (
              <Button variant="outlined" disabled={busy} onClick={() => void run('tos')}>
                Accept terms
              </Button>
            ) : null}
            <Button variant="contained" disabled={busy} onClick={() => void run('start')}>
              Start or continue
            </Button>
          </Stack>
        ) : null
      }
    >
      <QueryState
        isPending={verification.isPending}
        isError={verification.isError}
        error={verification.error}
        onRetry={() => void verification.refetch()}
      >
        {verification.data ? (
          <Stack spacing={1.5}>
            <Typography color="text.secondary" sx={{ fontSize: '0.85rem' }}>
              Subject · {verification.data.subject_type} · {verification.data.provider_status}
            </Typography>
            {verification.data.subject_type === 'business' || activeAccount?.type === 'business' ? (
              <TextField
                label="Business email for Bridge KYB"
                type="email"
                value={kycEmail}
                onChange={(event) => setKycEmail(event.target.value)}
                helperText="Bridge sends information requests to this address."
              />
            ) : null}
            {verification.data.outstanding_requirements.length > 0 ? (
              <Typography color="text.secondary" sx={{ fontSize: '0.85rem' }}>
                {verification.data.outstanding_requirements.join(' · ')}
              </Typography>
            ) : null}
            {verification.data.rejection_reason ? (
              <Alert severity="warning">{verification.data.rejection_reason}</Alert>
            ) : null}
          </Stack>
        ) : null}
      </QueryState>
    </VerifyCard>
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
    <VerifyCard
      title="Avenia · Brazil PIX"
      summary="Hosted Level-1 KYC before PIX tickets. Importing a Sumsub token is optional and is not an approval."
      status={kyc.data?.status}
      actions={
        <Stack spacing={1.25}>
          {kyc.data?.status === 'approved' ? (
            <Callout tone="success">Avenia KYC is complete.</Callout>
          ) : kyc.data?.hosted_url ? (
            <Button
              variant="contained"
              component="a"
              href={kyc.data.hosted_url}
              target="_blank"
              rel="noopener noreferrer"
            >
              Continue hosted KYC
            </Button>
          ) : (
            <Button variant="contained" disabled={busy || !canMoveMoney} onClick={() => void start()}>
              Start Avenia KYC
            </Button>
          )}
          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1} alignItems={{ sm: 'center' }}>
            <TextField
              label="Sumsub import token"
              value={importToken}
              onChange={(event) => setImportToken(event.target.value)}
            />
            <Button
              variant="outlined"
              disabled={busy || !canMoveMoney || !importToken.trim()}
              onClick={() => void importExisting()}
            >
              Import
            </Button>
          </Stack>
        </Stack>
      }
    >
      <QueryState
        isPending={kyc.isPending}
        isError={kyc.isError}
        error={kyc.error}
        onRetry={() => void kyc.refetch()}
      >
        {kyc.data ? (
          <Stack spacing={0.75}>
            {kyc.data.sub_account_id ? (
              <Typography color="text.secondary" sx={{ fontSize: '0.85rem' }}>
                Subaccount · {kyc.data.sub_account_id}
              </Typography>
            ) : null}
            {kyc.data.outstanding_requirements.length > 0 ? (
              <Typography color="text.secondary" sx={{ fontSize: '0.85rem' }}>
                {kyc.data.outstanding_requirements.join(' · ')}
              </Typography>
            ) : null}
            {kyc.data.rejection_reason ? (
              <Alert severity="warning">{kyc.data.rejection_reason}</Alert>
            ) : null}
          </Stack>
        ) : null}
      </QueryState>
    </VerifyCard>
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
    <VerifyCard
      title="OnMeta · India INR"
      summary="OnMeta KYC uses email (PAN / Aadhaar / liveness in their widget). Rheza prefills email when the pack has it."
      status={kyc.data?.status}
      actions={
        kyc.data?.status === 'approved' ? (
          <Callout tone="success">OnMeta KYC is complete.</Callout>
        ) : (
          <Stack spacing={1.25}>
            <TextField
              label="Email for OnMeta KYC"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
            />
            {kyc.data?.hosted_url ? (
              <Button
                variant="contained"
                component="a"
                href={kyc.data.hosted_url}
                target="_blank"
                rel="noopener noreferrer"
              >
                Continue OnMeta widget
              </Button>
            ) : (
              <Button
                variant="contained"
                disabled={busy || !canMoveMoney || !email.trim()}
                onClick={() => void start()}
              >
                Start OnMeta KYC
              </Button>
            )}
          </Stack>
        )
      }
    >
      <QueryState
        isPending={kyc.isPending}
        isError={kyc.isError}
        error={kyc.error}
        onRetry={() => void kyc.refetch()}
      >
        {kyc.data ? (
          <Stack spacing={0.75}>
            {kyc.data.outstanding_requirements.length > 0 ? (
              <Typography color="text.secondary" sx={{ fontSize: '0.85rem' }}>
                {kyc.data.outstanding_requirements.join(' · ')}
              </Typography>
            ) : null}
            {kyc.data.rejection_reason ? (
              <Alert severity="warning">{kyc.data.rejection_reason}</Alert>
            ) : null}
          </Stack>
        ) : null}
      </QueryState>
    </VerifyCard>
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
        <Typography sx={{ fontWeight: 700, mb: 1.5 }}>Rail KYC status</Typography>
        <QueryState
          isPending={connectionsQuery.isPending}
          isError={connectionsQuery.isError}
          error={connectionsQuery.error}
          onRetry={() => void connectionsQuery.refetch()}
          isEmpty={kycConnections.length === 0}
          emptyTitle="No KYC connections listed"
        >
          <Stack spacing={0.5}>
            {kycConnections.map((row) => (
              <Stack
                key={`${row.provider}:${row.capability}`}
                direction="row"
                justifyContent="space-between"
                alignItems="center"
                spacing={2}
                sx={{
                  py: 1.25,
                  px: 0.25,
                  borderBottom: '1px solid',
                  borderColor: 'divider',
                  '&:last-of-type': { borderBottom: 'none' },
                }}
              >
                <Typography sx={{ fontSize: '0.9rem', fontWeight: 600 }}>{row.display_name}</Typography>
                <LiveStatusChip status={row.verification_status || row.status} />
              </Stack>
            ))}
          </Stack>
        </QueryState>
        <Typography color="text.secondary" sx={{ mt: 1.5, fontSize: '0.8rem' }}>
          Honeycoin does not collect end-user KYC. Use Privy, Avenia, or OnMeta for rails that require it.
        </Typography>
      </CardContent>
    </Card>
  );
}
