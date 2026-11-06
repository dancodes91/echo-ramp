'use client';

import type { SignTypedDataParams } from '@privy-io/react-auth';
import { useSignMessage } from '@privy-io/react-auth';
import { Alert, Button, Stack, TextField, Typography } from '@mui/material';
import { useCallback, useEffect, useState } from 'react';

import { Callout } from '@/components/native/Callout';
import { usePlatform } from '@/components/platform/PlatformProvider';
import { financialEligibilityLabel, rhezaStanding, verificationLabel } from '@/lib/business-standing';
import { useEchoPrivyWallet } from '@/lib/privy/useEchoPrivyWallet';
import {
  createAccountSafe,
  createSafeProposal,
  listAccountSafes,
  reconcileSafeProposal,
  recordSafeDeployment,
  recordSafeExecution,
  safeExecutionCall,
  safeViewChallenge,
  openSafeAsOwner,
  signSafeProposal,
  getBusinessApplication,
  type SafeAccountView,
  type SafeContractCall,
} from '@/lib/platformApi';

function assertSafeTestnet(chainId: number): void {
  if (chainId !== 11155111 && chainId !== 84532) {
    throw new Error('Safe mainnet transactions are disabled');
  }
}

export function TreasurySafePanel() {
  const { token, activeAccount } = usePlatform();
  const wallet = useEchoPrivyWallet();
  const { signMessage } = useSignMessage();
  const [safes, setSafes] = useState<SafeAccountView[]>([]);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [ownerA, setOwnerA] = useState('');
  const [ownerB, setOwnerB] = useState('');
  const [recipient, setRecipient] = useState('');
  const [amountCents, setAmountCents] = useState('');
  const [otherSafeId, setOtherSafeId] = useState('');
  const [revealed, setRevealed] = useState<SafeAccountView | null>(null);
  const [pendingDeployment, setPendingDeployment] = useState<{ safeId: string; hash: string } | null>(null);
  const [pendingExecution, setPendingExecution] = useState<{ proposalId: string; hash: string } | null>(null);
  const [kybStatus, setKybStatus] = useState<string | null | undefined>(undefined);

  const business = activeAccount?.type.toLowerCase() === 'business';
  const canManage = activeAccount?.role.toLowerCase() === 'owner' || activeAccount?.role.toLowerCase() === 'admin';
  const accountId = activeAccount?.account_id;

  const load = useCallback(async () => {
    if (!token || !accountId || !business) {
      setSafes([]);
      return;
    }
    const result = await listAccountSafes(token, accountId);
    setSafes(result.safes);
    setNotice(result.organization_wallet);
  }, [accountId, business, token]);

  useEffect(() => {
    void load().catch((cause: unknown) => {
      setError(cause instanceof Error ? cause.message : 'The Safe treasury could not be loaded');
    });
  }, [load]);

  useEffect(() => {
    if (!token || !accountId || !business) {
      setKybStatus(null);
      return;
    }
    let cancelled = false;
    void getBusinessApplication(token, accountId)
      .then((application) => {
        if (!cancelled) {
          setKybStatus(application.status);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setKybStatus(null);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [accountId, business, token]);

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setError(null);
    try {
      await action();
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Safe request failed');
    } finally {
      setBusy(false);
    }
  }

  async function send(call: SafeContractCall): Promise<string> {
    assertSafeTestnet(call.chain_id);
    if (!wallet.address) {
      throw new Error('Connect the Privy wallet that will pay for this Sepolia transaction');
    }
    const result = await wallet.sendTransaction(
      {
        to: call.to,
        data: call.data,
        value: BigInt(call.value || '0'),
        chainId: call.chain_id,
      },
      { address: wallet.address },
    );
    return result.hash;
  }

  if (!business) {
    return (
      <Callout tone="info" title="Treasury Safe">
        A Sepolia treasury Safe is set up on a business account. The Privy organization wallet is a separate control and is not that Safe.
      </Callout>
    );
  }

  const treasury = safes.find((safe) => safe.kind === 'treasury') ?? null;
  const standing = rhezaStanding(activeAccount?.status ?? 'pending', kybStatus);
  const canStartFinancial = standing.financialAccess === 'eligible' && canManage;

  return (
    <Stack spacing={2}>
      <Callout tone="info" title="Sepolia treasury Safe">
        {notice ??
          'This Safe is the business treasury on Ethereum Sepolia. The Privy organization wallet is separate and is not this Safe. Mainnet stays disabled.'}
      </Callout>
      <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap>
        <Alert severity="info" sx={{ py: 0 }}>
          {verificationLabel(standing.verification)}. {financialEligibilityLabel(standing.financialAccess)}. N3XT, Lydiam, and live escrow are separate.
        </Alert>
      </Stack>
      {error ? <Alert severity="warning">{error}</Alert> : null}
      {!treasury && canManage ? (
        <Stack spacing={1.5}>
          <Typography sx={{ fontWeight: 700 }}>Create a 2-of-2 treasury</Typography>
          <TextField size="small" label="Owner address" value={ownerA} onChange={(event) => setOwnerA(event.target.value)} disabled={!canStartFinancial} />
          <TextField size="small" label="Second owner address" value={ownerB} onChange={(event) => setOwnerB(event.target.value)} disabled={!canStartFinancial} />
            <Button
              variant="contained"
              disabled={busy || !token || !canStartFinancial}
              onClick={() =>
                void run(async () => {
                  if (!token || !accountId) return;
                  if (pendingDeployment) {
                    await recordSafeDeployment(token, accountId, pendingDeployment.safeId, pendingDeployment.hash);
                    setPendingDeployment(null);
                    return;
                  }
                  const created = await createAccountSafe(token, accountId, {
                    kind: 'treasury',
                    owners: [ownerA, ownerB],
                    threshold: 2,
                  });
                  if (!created.deployment) {
                    return;
                  }
                  const hash = await send(created.deployment);
                  setPendingDeployment({ safeId: created.safe.id, hash });
                  await recordSafeDeployment(token, accountId, created.safe.id, hash);
                  setPendingDeployment(null);
                })
              }
            >
              {pendingDeployment ? 'Record the deployment already sent' : 'Create and deploy'}
            </Button>
        </Stack>
      ) : null}
      {treasury ? (
        <Stack spacing={1}>
          <Typography sx={{ fontWeight: 700 }}>{treasury.chain_name}</Typography>
          <Typography sx={{ fontSize: '0.85rem' }}>
            {treasury.deployed
              ? 'Deployed'
              : 'Predicted only. This address is not deployed until the contract code exists and the deployment has the required confirmations.'}{' '}
            {treasury.address}
          </Typography>
          <Typography sx={{ fontSize: '0.85rem' }}>
            USDC on {treasury.chain_name}. Threshold {treasury.threshold} of {treasury.owners.length}.
          </Typography>
          <Typography color="text.secondary" sx={{ fontSize: '0.8rem' }}>
            {treasury.limitation}
          </Typography>
          {treasury.deployed && canManage ? (
            <Stack spacing={1.5}>
              <TextField size="small" label="Recipient" value={recipient} onChange={(event) => setRecipient(event.target.value)} />
              <TextField
                size="small"
                label="Amount in cents"
                value={amountCents}
                onChange={(event) => setAmountCents(event.target.value)}
              />
              <Button
                variant="contained"
                disabled={busy || !token || !canStartFinancial}
                onClick={() =>
                  void run(async () => {
                    if (!token || !accountId) return;
                    const created = await createSafeProposal(token, accountId, treasury.id, {
                      kind: 'transfer',
                      recipient,
                      amount_cents: amountCents,
                    });
                    if (!wallet.address) {
                      throw new Error('Connect the Privy wallet that owns a seat on this Safe');
                    }
                    assertSafeTestnet(created.proposal.chain_id);
                    const signed = await wallet.signTypedData(created.typed_data as unknown as SignTypedDataParams, {
                      address: wallet.address,
                    });
                    await signSafeProposal(token, accountId, treasury.id, created.proposal.id, signed.signature);
                  })
                }
              >
                Propose and sign
              </Button>
            </Stack>
          ) : null}
          {treasury.proposals.map((proposal) => (
            <Stack key={proposal.id} spacing={0.5}>
              <Typography sx={{ fontSize: '0.85rem' }}>
                {proposal.display_currency} · {proposal.asset} {proposal.token_contract} · {proposal.chain_name} · {proposal.status}
              </Typography>
              <Typography sx={{ fontSize: '0.8rem' }}>
                {proposal.amount_base} base units to {proposal.recipient}
              </Typography>
              {proposal.notice ? (
                <Typography color="text.secondary" sx={{ fontSize: '0.8rem' }}>
                  {proposal.notice}
                </Typography>
              ) : null}
              {proposal.rheza_will_execute && proposal.status === 'signed' ? (
                <Button
                  size="small"
                  disabled={busy || !token || !canStartFinancial}
                  onClick={() =>
                    void run(async () => {
                      if (!token || !accountId) return;
                      if (pendingExecution?.proposalId === proposal.id) {
                        await recordSafeExecution(token, accountId, treasury.id, proposal.id, pendingExecution.hash);
                        setPendingExecution(null);
                        return;
                      }
                      const call = await safeExecutionCall(token, accountId, treasury.id, proposal.id);
                      const hash = await send(call.execution);
                      setPendingExecution({ proposalId: proposal.id, hash });
                      await recordSafeExecution(token, accountId, treasury.id, proposal.id, hash);
                      setPendingExecution(null);
                    })
                  }
                >
                  {pendingExecution?.proposalId === proposal.id
                    ? 'Record the execution already sent'
                    : 'Execute with this wallet'}
                </Button>
              ) : null}
              <Button
                size="small"
                disabled={busy || !token}
                onClick={() =>
                  void run(async () => {
                    if (!token || !accountId) return;
                    await reconcileSafeProposal(token, accountId, treasury.id, proposal.id);
                  })
                }
              >
                Reconcile
              </Button>
            </Stack>
          ))}
        </Stack>
      ) : null}
      <Stack spacing={1.5}>
        <Typography sx={{ fontWeight: 700 }}>Sign a Safe you were added to</Typography>
        <Typography color="text.secondary" sx={{ fontSize: '0.8rem' }}>
          No owners, amounts, or proposals are shown until this wallet signs a server challenge for its registered address.
        </Typography>
        <TextField size="small" label="Safe id" value={otherSafeId} onChange={(event) => setOtherSafeId(event.target.value)} />
        <Button
          variant="outlined"
          disabled={busy || !token}
          onClick={() =>
            void run(async () => {
              if (!token || !wallet.address) {
                throw new Error('Connect the Privy wallet that was registered as an owner');
              }
              const issued = await safeViewChallenge(token, otherSafeId.trim(), wallet.address);
              const signed = await signMessage({ message: issued.challenge }, { address: wallet.address });
              const opened = await openSafeAsOwner(token, otherSafeId.trim(), {
                address: wallet.address,
                challenge: issued.challenge,
                view_signature: signed.signature,
              });
              setRevealed(opened.safe);
            })
          }
        >
          Prove this wallet and show the Safe
        </Button>
        {revealed ? (
          <Typography sx={{ fontSize: '0.85rem' }}>
            {revealed.chain_name} · {revealed.address} · {revealed.proposals.length} proposal
            {revealed.proposals.length === 1 ? '' : 's'}
          </Typography>
        ) : null}
      </Stack>
    </Stack>
  );
}
