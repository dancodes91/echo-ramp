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
        subtitle="Business details, your named account, and last-mile tools. A pending row does not block the others."
      />
      <PendingBusinessPanel />
      <Card>
        <CardContent sx={{ py: 1, '&:last-child': { pb: 1 } }}>
          <SectionHeading
            title="Business details"
            note="Collected once. Each payment method still accepts you on its own."
          />
          <PackRow open={open === 'pack'} onToggle={() => toggle('pack')} />
          <PersonRow open={open === 'person'} onToggle={() => toggle('person')} />
          <SectionHeading
            title="Named account"
            note="The account in this business’s name."
          />
          <PrivyRow
            open={open === 'privy'}
            onOpen={() => setOpen('privy')}
            onToggle={() => toggle('privy')}
            divider={false}
          />
          <SectionHeading
            title="Last-mile tools"
            note="Local ways to collect and pay out. A pending country does not block another."
          />
          <HoneycoinRow />
          <AveniaRow open={open === 'avenia'} onToggle={() => toggle('avenia')} />
          <OnMetaRow
            open={open === 'onmeta'}
            onOpen={() => setOpen('onmeta')}
            onToggle={() => toggle('onmeta')}
            divider={false}
          />
        </CardContent>
      </Card>
    </Stack>
  );
}

function SectionHeading({ title, note }: { title: string; note: string }) {
  return (
    <Box sx={{ px: 0.5, pt: 2.5, pb: 0.5 }}>
      <Typography sx={{ fontWeight: 700 }}>{title}</Typography>
      <Typography color="text.secondary" sx={{ fontSize: '0.8rem', mt: 0.25 }}>
        {note}
      </Typography>
    </Box>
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
      note="Company, directors, and owners, entered once. This does not approve a payment method."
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
  divider = true,
}: {
  open: boolean;
  onOpen: () => void;
  onToggle: () => void;
  divider?: boolean;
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
      toast.error('Business setup needs an email so information requests have somewhere to go.');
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
      toast.success('Account setup updated');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Account setup failed');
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
      Continue setup
    </Button>
  ) : (
    <Button
      variant="contained"
      disabled={busy}
      onClick={() => void run(data.tos_accepted ? 'start' : 'tos')}
    >
      {data.tos_accepted ? 'Continue' : 'Set up account'}
    </Button>
  );

  return (
    <ChecklistRow
      title="US account"
      divider={divider}
      note="Card and bank on this account."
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
              Account type · {data.subject_type}
            </Typography>
            {isBusiness ? (
              <TextField
                label="Email for account setup"
                type="email"
                value={kycEmail}
                onChange={(event) => setKycEmail(event.target.value)}
                helperText="Information requests go to this address. Filled from the Rheza pack when that email is saved."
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
      title="Africa"
      note="Mobile money and bank. Customers are not asked for a local identity check."
      status={<Chip size="small" variant="outlined" label="No extra identity check" />}
    />
  );
}

function AveniaRow({ open, onToggle }: { open: boolean; onToggle: () => void }) {
  const { token, activeAccount, can } = usePlatform();
  const canSetUpProvider = can('setup.fiat_provider');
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
      toast.success('Brazil setup started');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Brazil setup failed');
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
      toast.success('Identity details imported');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Identity import failed');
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
      Continue
    </Button>
  ) : (
    <Button variant="contained" disabled={busy || !canSetUpProvider} onClick={() => void start()}>
      Start
    </Button>
  );

  return (
    <ChecklistRow
      title="Brazil"
      note="PIX. A local identity check still has to finish."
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
          {approved ? <Callout tone="success">Brazil has accepted this account.</Callout> : null}
          {data && data.outstanding_requirements.length > 0 ? (
            <Typography color="text.secondary" sx={{ fontSize: '0.85rem' }}>
              {data.outstanding_requirements.join(' · ')}
            </Typography>
          ) : null}
          {data?.rejection_reason ? <Alert severity="warning">{data.rejection_reason}</Alert> : null}
          {approved ? null : (
            <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1} alignItems={{ sm: 'center' }}>
              <TextField
                label="Identity import token"
                value={importToken}
                onChange={(event) => setImportToken(event.target.value)}
              />
              <Button
                variant="text"
                disabled={busy || !canSetUpProvider || !importToken.trim()}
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
  divider = true,
}: {
  open: boolean;
  onOpen: () => void;
  onToggle: () => void;
  divider?: boolean;
}) {
  const { token, activeAccount, can } = usePlatform();
  const canSetUpProvider = can('setup.fiat_provider');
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
      toast.success('India setup started');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'India setup failed');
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
      Continue
    </Button>
  ) : (
    <Button variant="contained" disabled={busy || !canSetUpProvider} onClick={() => void start()}>
      Start
    </Button>
  );

  return (
    <ChecklistRow
      title="India"
      divider={divider}
      note="UPI and bank transfer. A local identity check still has to finish. Email is filled from the Rheza pack when it is saved."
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
          {approved ? <Callout tone="success">India has accepted this account.</Callout> : null}
          {approved ? null : (
            <TextField
              label="Email for India"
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
      toast.success('Identity check updated');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not start the identity check');
    } finally {
      setBusy(false);
    }
  };

  return (
    <ChecklistRow
      title="Identity check"
      note="Optional. A payment method does not wait on this."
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
