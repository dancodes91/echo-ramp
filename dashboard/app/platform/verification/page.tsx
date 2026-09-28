'use client';

import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  Chip,
  Stack,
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
  useSumsubKyc,
} from '@/lib/query/hooks';
import { queryKeys } from '@/lib/query/keys';
import { useQueryClient } from '@tanstack/react-query';

type RowId = 'pack' | 'privy' | 'avenia' | 'onmeta' | 'person';

function focusToRow(focus: string | null): RowId | null {
  if (focus === 'avenia') {
    return 'avenia';
  }
  if (focus === 'onmeta') {
    return 'onmeta';
  }
  if (focus === 'privy') {
    return 'privy';
  }
  if (focus === 'sumsub') {
    return 'person';
  }
  return null;
}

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
  const [open, setOpen] = useState<RowId | null>(focusToRow(focus));

  useEffect(() => {
    setOpen(focusToRow(focus));
  }, [focus]);

  const toggle = (id: RowId) => {
    setOpen((current) => (current === id ? null : id));
  };

  return (
    <Stack spacing={3}>
      <PageHeader
        title="Business"
        subtitle="One Rheza pack. Each rail still accepts you on its own — a pending row does not block the others."
      />
      <PendingBusinessPanel />
      <Card>
        <CardContent sx={{ py: 0.5, '&:last-child': { pb: 0.5 } }}>
          <PackRow open={open === 'pack'} onToggle={() => toggle('pack')} />
          <PrivyRow
            open={open === 'privy'}
            onOpen={() => setOpen('privy')}
            onToggle={() => toggle('privy')}
          />
          <HoneycoinRow />
          <AveniaRow open={open === 'avenia'} onToggle={() => toggle('avenia')} />
          <OnMetaRow
            open={open === 'onmeta'}
            onOpen={() => setOpen('onmeta')}
            onToggle={() => toggle('onmeta')}
          />
          <PersonRow open={open === 'person'} onToggle={() => toggle('person')} />
        </CardContent>
      </Card>
    </Stack>
  );
}

function ChecklistRow({
  title,
  note,
  status,
  action,
  open,
  onToggle,
  children,
  divider = true,
}: {
  title: string;
  note: string;
  status: ReactNode;
  action?: ReactNode;
  open?: boolean;
  onToggle?: () => void;
  children?: ReactNode;
  divider?: boolean;
}) {
  return (
    <Box
      sx={{
        py: 1.75,
        borderBottom: divider ? '1px solid' : 'none',
        borderColor: 'divider',
      }}
    >
      <Stack
        direction={{ xs: 'column', sm: 'row' }}
        spacing={1.5}
        alignItems={{ sm: 'center' }}
        justifyContent="space-between"
      >
        <Box
          sx={{ minWidth: 0, flex: 1, cursor: onToggle ? 'pointer' : 'default' }}
          onClick={onToggle}
          onKeyDown={
            onToggle
              ? (event) => {
                  if (event.key === 'Enter' || event.key === ' ') {
                    event.preventDefault();
                    onToggle();
                  }
                }
              : undefined
          }
          role={onToggle ? 'button' : undefined}
          tabIndex={onToggle ? 0 : undefined}
        >
          <Typography sx={{ fontWeight: 700 }}>{title}</Typography>
          <Typography color="text.secondary" sx={{ mt: 0.35, fontSize: '0.85rem', lineHeight: 1.45 }}>
            {note}
          </Typography>
        </Box>
        <Stack
          direction="row"
          spacing={1.25}
          alignItems="center"
          flexShrink={0}
          onClick={(event) => event.stopPropagation()}
          onKeyDown={(event) => event.stopPropagation()}
        >
          {status}
          {action}
        </Stack>
      </Stack>
      {open && children ? <Box sx={{ mt: 2 }}>{children}</Box> : null}
    </Box>
  );
}

function PackRow({ open, onToggle }: { open: boolean; onToggle: () => void }) {
  const pack = useKybPack();
  const status = pack.data?.status ?? 'draft';

  return (
    <ChecklistRow
      title="Rheza pack"
      note="Company, directors, and owners, entered once. This is not a rail approval."
      status={<LiveStatusChip status={status} />}
      onToggle={onToggle}
      open={open}
      action={
        <Button variant={status === 'submitted' ? 'outlined' : 'contained'} onClick={onToggle}>
          {status === 'submitted' ? 'View pack' : 'Continue pack'}
        </Button>
      }
    >
      <QueryState
        isPending={pack.isPending}
        isError={pack.isError}
        error={pack.error}
        onRetry={() => void pack.refetch()}
      >
        <EchoKybPackCard embedded />
      </QueryState>
    </ChecklistRow>
  );
}

function PrivyRow({
  open,
  onOpen,
  onToggle,
}: {
  open: boolean;
  onOpen: () => void;
  onToggle: () => void;
}) {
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

  const data = verification.data;
  const isBusiness = data?.subject_type === 'business' || activeAccount?.type === 'business';
  const approved = data?.status === 'approved';

  const run = async (kind: 'tos' | 'start') => {
    if (!token || !activeAccount) {
      return;
    }
    if (isBusiness && !kycEmail.trim()) {
      onOpen();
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
        const result = await startPlatformAccountVerification(token, activeAccount.account_id, payload);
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

  const button = !data || approved ? null : data.hosted_url ? (
    <Button
      variant="contained"
      component="a"
      href={data.hosted_url}
      target="_blank"
      rel="noopener noreferrer"
    >
      Open Privy
    </Button>
  ) : (
    <Button
      variant="contained"
      disabled={busy}
      onClick={() => void run(data.tos_accepted ? 'start' : 'tos')}
    >
      {data.tos_accepted ? 'Continue Privy' : 'Accept terms'}
    </Button>
  );

  return (
    <ChecklistRow
      title="Privy"
      note="Card, bank, and payouts. Rheza stores the verdict, not the documents."
      status={data?.status ? <LiveStatusChip status={data.status} /> : <LiveStatusChip status="not_started" />}
      onToggle={onToggle}
      open={open}
      action={button}
    >
      <QueryState
        isPending={verification.isPending}
        isError={verification.isError}
        error={verification.error}
        onRetry={() => void verification.refetch()}
      >
        {data ? (
          <Stack spacing={1.5}>
            <Typography color="text.secondary" sx={{ fontSize: '0.85rem' }}>
              Subject · {data.subject_type}
              {data.provider_status ? ` · ${data.provider_status}` : ''}
            </Typography>
            {isBusiness ? (
              <TextField
                label="Business email for Bridge KYB"
                type="email"
                value={kycEmail}
                onChange={(event) => setKycEmail(event.target.value)}
                helperText="Bridge sends information requests to this address. Filled from the Rheza pack when that email is saved."
              />
            ) : null}
            {data.outstanding_requirements.length > 0 ? (
              <Typography color="text.secondary" sx={{ fontSize: '0.85rem' }}>
                {data.outstanding_requirements.join(' · ')}
              </Typography>
            ) : null}
            {data.rejection_reason ? <Alert severity="warning">{data.rejection_reason}</Alert> : null}
          </Stack>
        ) : null}
      </QueryState>
    </ChecklistRow>
  );
}

function HoneycoinRow() {
  return (
    <ChecklistRow
      title="Honeycoin"
      note="Africa. Customers are not asked for Honeycoin KYC."
      status={<Chip size="small" variant="outlined" label="No end-user KYC" />}
    />
  );
}

function AveniaRow({ open, onToggle }: { open: boolean; onToggle: () => void }) {
  const { token, activeAccount, canMoveMoney } = usePlatform();
  const toast = useToast();
  const queryClient = useQueryClient();
  const kyc = useAveniaKyc();
  const [importToken, setImportToken] = useState('');
  const [busy, setBusy] = useState(false);
  const data = kyc.data;
  const approved = data?.status === 'approved';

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

  const button = approved ? null : data?.hosted_url ? (
    <Button
      variant="contained"
      component="a"
      href={data.hosted_url}
      target="_blank"
      rel="noopener noreferrer"
    >
      Continue Avenia
    </Button>
  ) : (
    <Button variant="contained" disabled={busy || !canMoveMoney} onClick={() => void start()}>
      Start Avenia
    </Button>
  );

  return (
    <ChecklistRow
      title="Avenia"
      note="Brazil. Their hosted check still has to finish. A Sumsub import is not an approval."
      status={<LiveStatusChip status={data?.status ?? 'not_started'} />}
      onToggle={onToggle}
      open={open}
      action={button}
    >
      <QueryState
        isPending={kyc.isPending}
        isError={kyc.isError}
        error={kyc.error}
        onRetry={() => void kyc.refetch()}
      >
        <Stack spacing={1.25}>
          {approved ? <Callout tone="success">Avenia has accepted this account.</Callout> : null}
          {data?.sub_account_id ? (
            <Typography color="text.secondary" sx={{ fontSize: '0.85rem' }}>
              Subaccount · {data.sub_account_id}
            </Typography>
          ) : null}
          {data && data.outstanding_requirements.length > 0 ? (
            <Typography color="text.secondary" sx={{ fontSize: '0.85rem' }}>
              {data.outstanding_requirements.join(' · ')}
            </Typography>
          ) : null}
          {data?.rejection_reason ? <Alert severity="warning">{data.rejection_reason}</Alert> : null}
          {approved ? null : (
            <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1} alignItems={{ sm: 'center' }}>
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
                Import
              </Button>
            </Stack>
          )}
        </Stack>
      </QueryState>
    </ChecklistRow>
  );
}

function OnMetaRow({
  open,
  onOpen,
  onToggle,
}: {
  open: boolean;
  onOpen: () => void;
  onToggle: () => void;
}) {
  const { token, activeAccount, canMoveMoney } = usePlatform();
  const toast = useToast();
  const queryClient = useQueryClient();
  const kyc = useOnmetaKyc();
  const kybPack = useKybPack();
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const data = kyc.data;
  const approved = data?.status === 'approved';

  useEffect(() => {
    if (data?.email) {
      setEmail(data.email);
      return;
    }
    const packed = typeof kybPack.data?.pack.contactEmail === 'string' ? kybPack.data.pack.contactEmail : '';
    if (packed) {
      setEmail((current) => current || packed);
    }
  }, [data?.email, kybPack.data]);

  const start = async () => {
    if (!email.trim()) {
      onOpen();
      return;
    }
    if (!token || !activeAccount) {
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

  const button = approved ? null : data?.hosted_url ? (
    <Button
      variant="contained"
      component="a"
      href={data.hosted_url}
      target="_blank"
      rel="noopener noreferrer"
    >
      Continue OnMeta
    </Button>
  ) : (
    <Button variant="contained" disabled={busy || !canMoveMoney} onClick={() => void start()}>
      Start OnMeta
    </Button>
  );

  return (
    <ChecklistRow
      title="OnMeta"
      note="India. Their widget still runs PAN, Aadhaar, and liveness. Email is filled from the Rheza pack when it is saved."
      status={<LiveStatusChip status={data?.status ?? 'not_started'} />}
      onToggle={onToggle}
      open={open}
      action={button}
    >
      <QueryState
        isPending={kyc.isPending}
        isError={kyc.isError}
        error={kyc.error}
        onRetry={() => void kyc.refetch()}
      >
        <Stack spacing={1.25}>
          {approved ? <Callout tone="success">OnMeta has accepted this account.</Callout> : null}
          {approved ? null : (
            <TextField
              label="Email for OnMeta"
              type="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
            />
          )}
          {data && data.outstanding_requirements.length > 0 ? (
            <Typography color="text.secondary" sx={{ fontSize: '0.85rem' }}>
              {data.outstanding_requirements.join(' · ')}
            </Typography>
          ) : null}
          {data?.rejection_reason ? <Alert severity="warning">{data.rejection_reason}</Alert> : null}
        </Stack>
      </QueryState>
    </ChecklistRow>
  );
}

function PersonRow({ open, onToggle }: { open: boolean; onToggle: () => void }) {
  const { token, session } = usePlatform();
  const toast = useToast();
  const queryClient = useQueryClient();
  const kycQuery = useSumsubKyc();
  const status = kycQuery.data?.status ?? session?.kyc.status ?? 'not_started';
  const [busy, setBusy] = useState(false);
  const approved = status === 'approved';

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
    <ChecklistRow
      title="Person pre-screen"
      note="Optional. A rail does not wait on this."
      status={<LiveStatusChip status={status} />}
      onToggle={onToggle}
      open={open}
      divider={false}
      action={
        approved ? null : (
          <Button variant="outlined" disabled={busy} onClick={() => void start()}>
            Continue
          </Button>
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
    </ChecklistRow>
  );
}
