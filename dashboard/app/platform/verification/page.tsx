'use client';

import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  Chip,
  Stack,
  Tab,
  Tabs,
  TextField,
  Typography,
  useMediaQuery,
  useTheme,
} from '@mui/material';
import { useSearchParams } from 'next/navigation';
import { createContext, Suspense, useContext, useEffect, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

import { EchoKybPackCard } from '@/components/native/EchoKybPackCard';
import { Callout } from '@/components/native/Callout';
import { PageHeader } from '@/components/native/PageHeader';
import { usePlatform } from '@/components/platform/PlatformProvider';
import { LiveStatusChip } from '@/components/system/LiveStatusChip';
import { PageSkeleton, QueryState } from '@/components/system/QueryState';
import { useToast } from '@/components/system/ToastProvider';
import { firstDenialMessage } from '@/lib/account-capabilities';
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
type Section = 'company' | 'account' | 'payments';

const SECTION_FOR: Record<RowId, Section> = {
  pack: 'company',
  person: 'company',
  privy: 'account',
  avenia: 'payments',
  onmeta: 'payments',
};

const SECTION_NOTE: Record<Section, string> = {
  company: 'Collected once. Each payment method still accepts you on its own.',
  account: 'The account in this business’s name.',
  payments: 'Local ways to collect and pay out. A pending country does not block another.',
};

const DetailHostContext = createContext<HTMLElement | null>(null);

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
  const theme = useTheme();
  const narrow = useMediaQuery(theme.breakpoints.down('md'), { noSsr: true });
  const searchParams = useSearchParams();
  const focus = searchParams.get('provider');
  const focused = focusToRow(focus);
  const [section, setSection] = useState<Section>(focused ? SECTION_FOR[focused] : 'company');
  const [selected, setSelected] = useState<RowId | null>(focused);
  const [detailHost, setDetailHost] = useState<HTMLElement | null>(null);

  useEffect(() => {
    const next = focusToRow(focus);
    setSelected(next);
    if (next) {
      setSection(SECTION_FOR[next]);
    }
  }, [focus]);

  const showList = !narrow || !selected;
  const showDetail = !narrow || Boolean(selected);

  return (
    <DetailHostContext.Provider value={detailHost}>
      <Stack spacing={3}>
        <PageHeader
          title="Business"
          subtitle="Company details, the named account, and payment countries. Open a step to work on it."
        />
        <UnlocksSummary />
        <Box>
          <Tabs
            value={section}
            onChange={(_event, value: Section) => {
              setSection(value);
              setSelected(null);
            }}
            variant="scrollable"
            scrollButtons="auto"
          >
            <Tab value="company" label="Company" />
            <Tab value="account" label="Account" />
            <Tab value="payments" label="Payments" />
          </Tabs>
          <Typography color="text.secondary" sx={{ fontSize: '0.85rem', mt: 1.5 }}>
            {SECTION_NOTE[section]}
          </Typography>
        </Box>
        <Box
          sx={{
            display: 'grid',
            gridTemplateColumns: { xs: '1fr', md: 'minmax(280px, 380px) minmax(0, 1fr)' },
            gap: 2,
            alignItems: 'start',
          }}
        >
          <Card sx={{ display: showList ? 'block' : 'none' }}>
            <CardContent sx={{ py: 0.5, '&:last-child': { pb: 0.5 } }}>
              {section === 'company' ? (
                <>
                  <PackRow selected={selected === 'pack'} onSelect={() => setSelected('pack')} />
                  <PersonRow
                    selected={selected === 'person'}
                    onSelect={() => setSelected('person')}
                    divider={false}
                  />
                </>
              ) : null}
              {section === 'account' ? (
                <PrivyRow
                  selected={selected === 'privy'}
                  onSelect={() => setSelected('privy')}
                  divider={false}
                />
              ) : null}
              {section === 'payments' ? (
                <>
                  <HoneycoinRow />
                  <AveniaRow
                    selected={selected === 'avenia'}
                    onSelect={() => setSelected('avenia')}
                  />
                  <OnMetaRow
                    selected={selected === 'onmeta'}
                    onSelect={() => setSelected('onmeta')}
                    divider={false}
                  />
                </>
              ) : null}
            </CardContent>
          </Card>
          <Card sx={{ display: showDetail ? 'block' : 'none', minHeight: 280 }}>
            <CardContent>
              {narrow && selected ? (
                <Button
                  startIcon={<ArrowBackIcon />}
                  onClick={() => setSelected(null)}
                  sx={{ mb: 2, ml: -1 }}
                >
                  Back
                </Button>
              ) : null}
              <Box ref={setDetailHost} />
              {selected ? null : (
                <Typography color="text.secondary" sx={{ fontSize: '0.9rem' }}>
                  Select a step.
                </Typography>
              )}
            </CardContent>
          </Card>
        </Box>
      </Stack>
    </DetailHostContext.Provider>
  );
}

function UnlocksSummary() {
  const { capabilities } = usePlatform();
  const eligibility = capabilities?.eligibility;
  const wallet = eligibility?.wallet;
  const quorum = eligibility?.privy_business_quorum;
  const walletHint = wallet && !wallet.allowed ? firstDenialMessage(wallet) : null;
  const quorumHint =
    quorum && quorum.status !== 'active'
      ? `${quorum.available_members} of ${quorum.required_members} linked administrators`
      : null;
  const hint = [walletHint, quorumHint].filter(Boolean).join(' · ');

  return (
    <Stack spacing={1}>
      <Typography sx={{ fontWeight: 700 }}>What this unlocks</Typography>
      <Stack direction="row" spacing={2} flexWrap="wrap" useFlexGap alignItems="center">
        <Stack direction="row" spacing={1} alignItems="center">
          <Typography color="text.secondary" sx={{ fontSize: '0.85rem' }}>
            Wallet
          </Typography>
          <LiveStatusChip status={wallet?.allowed ? 'active' : 'pending'} />
        </Stack>
        <Stack direction="row" spacing={1} alignItems="center">
          <Typography color="text.secondary" sx={{ fontSize: '0.85rem' }}>
            Sanctions
          </Typography>
          <LiveStatusChip status={eligibility?.sanctions ?? 'unknown'} />
        </Stack>
        <Stack direction="row" spacing={1} alignItems="center">
          <Typography color="text.secondary" sx={{ fontSize: '0.85rem' }}>
            Signing quorum
          </Typography>
          <LiveStatusChip status={quorum?.status ?? 'not_started'} />
        </Stack>
      </Stack>
      {hint ? (
        <Typography color="text.secondary" sx={{ fontSize: '0.8rem' }}>
          {hint}
        </Typography>
      ) : null}
    </Stack>
  );
}

function TaskDetail({ active, children }: { active: boolean; children: ReactNode }) {
  const host = useContext(DetailHostContext);
  if (!active || !host) {
    return null;
  }
  return createPortal(children, host);
}

function ChecklistRow({
  title,
  note,
  status,
  action,
  selected = false,
  onSelect,
  children,
  divider = true,
}: {
  title: string;
  note: string;
  status: ReactNode;
  action?: ReactNode;
  selected?: boolean;
  onSelect?: () => void;
  children?: ReactNode;
  divider?: boolean;
}) {
  const theme = useTheme();
  const narrow = useMediaQuery(theme.breakpoints.down('md'), { noSsr: true });
  const listHidden = narrow && selected;

  return (
    <Box
      sx={{
        py: 1.75,
        borderBottom: divider ? '1px solid' : 'none',
        borderColor: 'divider',
        borderLeft: '3px solid',
        borderLeftColor: selected ? 'primary.main' : 'transparent',
        bgcolor: selected ? 'action.selected' : 'transparent',
        px: 1,
      }}
    >
      <Stack
        direction={{ xs: 'column', sm: 'row' }}
        spacing={1.5}
        alignItems={{ sm: 'center' }}
        justifyContent="space-between"
      >
        <Box
          sx={{ minWidth: 0, flex: 1, cursor: onSelect ? 'pointer' : 'default' }}
          onClick={onSelect}
          onKeyDown={
            onSelect
              ? (event) => {
                  if (event.key === 'Enter' || event.key === ' ') {
                    event.preventDefault();
                    onSelect();
                  }
                }
              : undefined
          }
          role={onSelect ? 'button' : undefined}
          tabIndex={onSelect ? 0 : undefined}
          aria-pressed={onSelect ? selected : undefined}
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
          {listHidden ? null : action}
        </Stack>
      </Stack>
      <TaskDetail active={Boolean(selected && children)}>
        <Stack spacing={2}>
          <Stack direction="row" spacing={1.5} alignItems="center" justifyContent="space-between">
            <Typography sx={{ fontWeight: 700 }}>{title}</Typography>
            {listHidden ? status : null}
          </Stack>
          {children}
          {listHidden ? action : null}
        </Stack>
      </TaskDetail>
    </Box>
  );
}

function PackRow({ selected, onSelect }: { selected: boolean; onSelect: () => void }) {
  const pack = useKybPack();
  const status = pack.data?.status ?? 'draft';

  return (
    <ChecklistRow
      title="Rheza pack"
      note="Company, directors, and owners, entered once. This does not approve a payment method."
      status={<LiveStatusChip status={status} />}
      selected={selected}
      onSelect={onSelect}
      action={
        <Button variant={status === 'submitted' ? 'outlined' : 'contained'} onClick={onSelect}>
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
  selected,
  onSelect,
  divider = true,
}: {
  selected: boolean;
  onSelect: () => void;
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
      onSelect();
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
      selected={selected}
      onSelect={onSelect}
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

function AveniaRow({ selected, onSelect }: { selected: boolean; onSelect: () => void }) {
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
      selected={selected}
      onSelect={onSelect}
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
  selected,
  onSelect,
  divider = true,
}: {
  selected: boolean;
  onSelect: () => void;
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
      onSelect();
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
      selected={selected}
      onSelect={onSelect}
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

function PersonRow({
  selected,
  onSelect,
  divider = true,
}: {
  selected: boolean;
  onSelect: () => void;
  divider?: boolean;
}) {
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
      note="Required before wallet payments. Payment providers still approve their own fiat access."
      status={<LiveStatusChip status={status} />}
      selected={selected}
      onSelect={onSelect}
      divider={divider}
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
