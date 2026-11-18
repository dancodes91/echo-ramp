'use client';

import type { SignTypedDataParams } from '@privy-io/react-auth';
import { useSignMessage } from '@privy-io/react-auth';
import { Alert, Box, Button, Stack, TextField, Typography } from '@mui/material';
import { forwardRef, useEffect, useState } from 'react';

import { useEchoPrivyWallet } from '@/lib/privy/useEchoPrivyWallet';
import {
  deployServerTradeSafe,
  openSafeAsOwner,
  ownerExecutionCall,
  ownerRecordExecution,
  ownerSignProposal,
  ownerTypedData,
  prepareDirectFunding,
  recordServerSafeSigners,
  recordTradeSafeDeployment,
  reportDirectFunding,
  safeViewChallenge,
  shortAddress,
  type SafeAccountView,
  type SafeContractCall,
  type SafeOwnerProof,
  type ServerTradeDetail,
} from '@/lib/platformApi';
import { parseUsdToCents } from '@/lib/trades/model';
import { usd, WINDOW } from '@/lib/trades/window';

/** Safe transactions stay on testnets. Mainnet is refused before the wallet is asked. */
const SAFE_TESTNET_CHAIN_IDS = new Set([11155111, 84532]);

function assertSafeTestnet(chainId: number): void {
  if (!SAFE_TESTNET_CHAIN_IDS.has(chainId)) {
    throw new Error('Safe mainnet transactions are disabled');
  }
}

function sameAddress(left: string | null | undefined, right: string | null | undefined): boolean {
  return Boolean(left && right && left.toLowerCase() === right.toLowerCase());
}

const FUNDING_STATUS: Record<string, string> = {
  submitted: 'Waiting for the receipt',
  confirmed: 'Confirmed escrow funding',
  unmatched: 'Confirmed, flagged for reconciliation',
  rejected: 'No matching transfer in the receipt',
  reverted: 'Reverted on chain',
};

type Seat = 'importer' | 'exporter' | 'third';
type OwnerSession = SafeOwnerProof & { expiresAt: number };

const sectionSx = { borderTop: `1px solid ${WINDOW.lineSoft}`, pt: 1.5, display: 'flex', flexDirection: 'column', gap: 1 } as const;
const buttonSx = { alignSelf: 'flex-start', minHeight: 40, color: WINDOW.text, borderColor: WINDOW.line } as const;
const noteSx = { fontSize: '0.8rem', color: WINDOW.faint } as const;

export const TradeSafePanel = forwardRef<HTMLElement, {
  token: string;
  trade: ServerTradeDetail;
  onChanged: () => Promise<unknown>;
}>(function TradeSafePanel({ token, trade, onChanged }, ref) {
  const wallet = useEchoPrivyWallet();
  const { signMessage } = useSignMessage();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [owners, setOwners] = useState<[string, string, string]>(['', '', '']);
  const [amount, setAmount] = useState('');
  const [session, setSession] = useState<OwnerSession | null>(null);
  const [ownerSafe, setOwnerSafe] = useState<SafeAccountView | null>(null);
  const [pendingDeployment, setPendingDeployment] = useState<string | null>(null);
  const [pendingFunding, setPendingFunding] = useState<{ txHash: string; from: string; cents: string } | null>(null);
  const [pendingExecution, setPendingExecution] = useState<{ proposalId: string; hash: string } | null>(null);

  const role = trade.your_role;
  const ownStanding = role === 'importer' ? trade.importer_financial_access : role === 'exporter' ? trade.exporter_financial_access : undefined;
  const financial = ownStanding === 'eligible';
  const safe = trade.safe;
  const signers = safe?.signers ?? null;
  const deployed = safe?.deployment_status === 'deployed';
  const seat: Seat | null = signers
    ? sameAddress(wallet.address, signers.importer)
      ? 'importer'
      : sameAddress(wallet.address, signers.exporter)
        ? 'exporter'
        : sameAddress(wallet.address, signers.third)
          ? 'third'
          : null
    : null;

  useEffect(() => {
    setOwnerSafe(null);
    setSession(null);
  }, [wallet.address, safe?.safe_id]);

  async function run(action: () => Promise<string | void>) {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const message = await action();
      if (message) setNotice(message);
      await onChanged();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'The Safe request failed.');
    } finally {
      setBusy(false);
    }
  }

  function requireWallet(purpose: string): string {
    if (!wallet.address) throw new Error(`Connect the Privy wallet ${purpose}.`);
    return wallet.address;
  }

  async function send(call: SafeContractCall): Promise<string> {
    assertSafeTestnet(call.chain_id);
    const address = requireWallet('that will pay gas for this Sepolia transaction');
    const result = await wallet.sendTransaction(
      { to: call.to, data: call.data, value: BigInt(call.value || '0'), chainId: call.chain_id },
      { address },
    );
    return result.hash;
  }

  async function ownerProof(): Promise<SafeOwnerProof> {
    if (!safe?.safe_id) throw new Error('The trade Safe is not recorded yet.');
    if (session && sameAddress(session.address, wallet.address) && session.expiresAt - Date.now() > 30_000) {
      return session;
    }
    const address = requireWallet('registered as a signer on this trade');
    const issued = await safeViewChallenge(token, safe.safe_id, address);
    const signed = await signMessage({ message: issued.challenge }, { address });
    const next = { address, challenge: issued.challenge, view_signature: signed.signature, expiresAt: Date.parse(issued.expiresAt) };
    setSession(next);
    return next;
  }

  async function openOwnerView(): Promise<SafeAccountView> {
    if (!safe?.safe_id) throw new Error('The trade Safe is not recorded yet.');
    const proof = await ownerProof();
    const opened = await openSafeAsOwner(token, safe.safe_id, proof);
    setOwnerSafe(opened.safe);
    return opened.safe;
  }

  if (!trade.effective_terms_version_id) {
    return null;
  }

  return (
    <Box
      ref={ref}
      component="section"
      aria-label="Trade Safe"
      sx={{ bgcolor: WINDOW.card, borderRadius: '8px', p: 2.5, display: 'flex', flexDirection: 'column', gap: 1.5 }}
    >
      <Typography sx={{ fontSize: '1rem', fontWeight: 500, color: WINDOW.text }}>Trade Safe · Ethereum Sepolia testnet</Typography>
      <Typography sx={noteSx}>
        A 2-of-3 Safe holds the escrow in USDC. The importer, the exporter, and a third signer each hold one seat. Rheza prepares
        transactions; your Privy wallet sends and signs them. Mainnet is disabled.
      </Typography>
      {error ? <Alert severity="error" onClose={() => setError(null)}>{error}</Alert> : null}
      {notice ? <Alert severity="info" onClose={() => setNotice(null)}>{notice}</Alert> : null}
      {!financial && role !== 'guest' ? (
        <Alert severity="info">Safe and escrow actions open once your business has financial access.</Alert>
      ) : null}

      {!signers && role !== 'guest' ? (
        <Box sx={sectionSx}>
          <Typography sx={{ fontWeight: 500 }}>Signer addresses</Typography>
          <Typography sx={noteSx}>Three distinct wallets. The third signer is not a business member and is not an arbitrator.</Typography>
          {(['Importer signer', 'Exporter signer', 'Third signer'] as const).map((label, index) => (
            <TextField
              key={label}
              size="small"
              label={label}
              value={owners[index]}
              onChange={(event) =>
                setOwners((current) => current.map((value, item) => (item === index ? event.target.value.trim() : value)) as [string, string, string])
              }
              sx={{ '& .MuiInputBase-root': { color: WINDOW.text } }}
            />
          ))}
          {wallet.address ? (
            <Button
              size="small"
              sx={buttonSx}
              onClick={() =>
                setOwners((current) => {
                  const next = [...current] as [string, string, string];
                  next[role === 'exporter' ? 1 : 0] = wallet.address ?? '';
                  return next;
                })
              }
            >
              Use my connected wallet for my seat
            </Button>
          ) : null}
          <Button
            variant="outlined"
            sx={buttonSx}
            disabled={busy || !financial}
            onClick={() =>
              void run(async () => {
                await recordServerSafeSigners(token, trade.id, owners);
                return 'The three signer addresses are recorded for the locked terms. The Safe is not deployed yet.';
              })
            }
          >
            Save signer addresses
          </Button>
        </Box>
      ) : null}

      {signers ? (
        <Box sx={sectionSx}>
          <Typography sx={{ fontWeight: 500 }}>
            {deployed ? 'Deployed' : safe?.safe_id ? 'Recorded, not deployed' : 'Signers recorded'}
            {safe?.address ? ` · ${safe.address}` : ''}
          </Typography>
          <Typography sx={noteSx}>
            Importer {shortAddress(signers.importer)} · Exporter {shortAddress(signers.exporter)} · Third {shortAddress(signers.third)}
            {seat ? ` · Your connected wallet holds the ${seat} seat.` : wallet.address ? ' · Your connected wallet holds no seat.' : ''}
          </Typography>
          {safe?.safe_id && !safe.owners_match && deployed ? (
            <Alert severity="warning">The deployed owners or threshold do not match the signers on the locked terms. Funding and settlement stay closed.</Alert>
          ) : null}
          {!deployed && role === 'importer' ? (
            <Button
              variant="contained"
              sx={{ alignSelf: 'flex-start', minHeight: 40 }}
              disabled={busy || !financial}
              onClick={() =>
                void run(async () => {
                  if (pendingDeployment) {
                    const recorded = await recordTradeSafeDeployment(token, trade.id, pendingDeployment);
                    setPendingDeployment(null);
                    return recorded.deployed ? 'The trade Safe is deployed.' : 'The deployment is recorded and waiting for confirmations.';
                  }
                  const prepared = await deployServerTradeSafe(token, trade.id);
                  if (!prepared.deployment) {
                    return prepared.deployed ? 'The trade Safe is deployed.' : 'A deployment is already waiting for confirmations.';
                  }
                  const hash = await send(prepared.deployment);
                  setPendingDeployment(hash);
                  const recorded = await recordTradeSafeDeployment(token, trade.id, hash);
                  setPendingDeployment(null);
                  return recorded.deployed ? 'The trade Safe is deployed.' : 'The deployment was sent and is waiting for confirmations.';
                })
              }
            >
              {pendingDeployment ? 'Record the deployment already sent' : safe?.safe_id ? 'Deploy or check the deployment' : 'Prepare and deploy the trade Safe'}
            </Button>
          ) : null}
          {!deployed && role === 'exporter' ? (
            <Typography sx={noteSx}>The importer deploys the trade Safe from their wallet.</Typography>
          ) : null}
        </Box>
      ) : null}

      {deployed && role === 'importer' && trade.escrow_status !== 'funded' ? (
        <Box sx={sectionSx}>
          <Typography sx={{ fontWeight: 500 }}>Fund from your wallet</Typography>
          <Typography sx={noteSx}>
            Sends Sepolia USDC from the importer signer wallet straight to the trade Safe. Escrow is funded only once the receipt
            confirms. Still open to fund: {usd(trade.funding_open_cents)}.
          </Typography>
          <TextField
            size="small"
            label="Amount in USD"
            value={amount}
            onChange={(event) => setAmount(event.target.value)}
            sx={{ maxWidth: 240, '& .MuiInputBase-root': { color: WINDOW.text } }}
          />
          <Button
            variant="contained"
            sx={{ alignSelf: 'flex-start', minHeight: 40 }}
            disabled={busy || !financial || (!pendingFunding && !amount.trim())}
            onClick={() =>
              void run(async () => {
                if (pendingFunding) {
                  const reported = await reportDirectFunding(token, trade.id, {
                    tx_hash: pendingFunding.txHash,
                    from_address: pendingFunding.from,
                    usd_cents: pendingFunding.cents,
                  });
                  setPendingFunding(null);
                  return FUNDING_STATUS[reported.funding.status];
                }
                const cents = parseUsdToCents(amount.replace(/,/g, ''));
                if (!cents) throw new Error('Enter an amount in USD, with up to 2 decimal places.');
                const from = requireWallet('that holds the importer seat');
                const prepared = await prepareDirectFunding(token, trade.id, { from_address: from, usd_cents: cents });
                const txHash = await send(prepared.call);
                setPendingFunding({ txHash, from, cents });
                const reported = await reportDirectFunding(token, trade.id, { tx_hash: txHash, from_address: from, usd_cents: cents });
                setPendingFunding(null);
                setAmount('');
                return FUNDING_STATUS[reported.funding.status];
              })
            }
          >
            {pendingFunding ? 'Report the transfer already sent' : 'Send USDC to the trade Safe'}
          </Button>
        </Box>
      ) : null}

      {trade.direct_fundings.length > 0 ? (
        <Box sx={sectionSx}>
          <Typography sx={{ fontWeight: 500 }}>Wallet transfers to the Safe</Typography>
          {trade.direct_fundings.map((funding) => (
            <Stack key={funding.id} direction="row" spacing={1} alignItems="center" flexWrap="wrap" useFlexGap>
              <Typography sx={{ fontSize: '0.85rem', fontVariantNumeric: 'tabular-nums' }}>
                {usd(funding.usd_cents)} {funding.token_symbol} · {shortAddress(funding.tx_hash, 8)} · {FUNDING_STATUS[funding.status] ?? funding.status}
                {funding.failure_reason ? ` · ${funding.failure_reason}` : ''}
              </Typography>
              {role === 'importer' && (funding.status === 'submitted' || funding.status === 'rejected') ? (
                <Button
                  size="small"
                  sx={buttonSx}
                  disabled={busy}
                  onClick={() =>
                    void run(async () => {
                      const reported = await reportDirectFunding(token, trade.id, {
                        tx_hash: funding.tx_hash,
                        from_address: funding.from_address,
                        usd_cents: funding.usd_cents,
                      });
                      return FUNDING_STATUS[reported.funding.status];
                    })
                  }
                >
                  Check the receipt again
                </Button>
              ) : null}
            </Stack>
          ))}
        </Box>
      ) : null}

      {deployed && signers ? (
        <Box sx={sectionSx}>
          <Typography sx={{ fontWeight: 500 }}>Release and refund proposals</Typography>
          <Typography sx={noteSx}>
            Owners, signatures, and proposal details appear after your wallet signs a server challenge for its seat. That message is
            not a Safe transaction signature.
          </Typography>
          <Button
            variant="outlined"
            sx={buttonSx}
            disabled={busy || !seat}
            onClick={() => void run(async () => {
              await openOwnerView();
            })}
          >
            {ownerSafe ? 'Refresh proposals' : 'Prove my seat and show proposals'}
          </Button>
          {!seat && wallet.address ? <Typography sx={noteSx}>Connect the wallet registered for a seat on this Safe.</Typography> : null}
          {ownerSafe?.proposals.length === 0 ? <Typography sx={noteSx}>No proposals on this Safe yet.</Typography> : null}
          {ownerSafe?.proposals.map((proposal) => {
            const signedByMe = proposal.signatures?.some((entry) => sameAddress(entry.signer, wallet.address)) ?? false;
            const count = proposal.signatures?.length ?? 0;
            return (
              <Stack key={proposal.id} spacing={0.5} sx={{ borderLeft: `2px solid ${WINDOW.line}`, pl: 1.25 }}>
                <Typography sx={{ fontSize: '0.85rem' }}>
                  {proposal.kind} · {proposal.status} · {count} of {ownerSafe.threshold} signatures · nonce {proposal.nonce}
                </Typography>
                <Typography sx={{ fontSize: '0.8rem', color: WINDOW.muted }}>
                  {proposal.amount_base} base units of {proposal.asset} to {proposal.recipient} on {proposal.chain_name}
                </Typography>
                {proposal.notice ? <Typography sx={noteSx}>{proposal.notice}</Typography> : null}
                <Stack direction="row" spacing={1}>
                  {proposal.rheza_will_execute && !signedByMe && proposal.status === 'proposed' ? (
                    <Button
                      size="small"
                      variant="outlined"
                      sx={buttonSx}
                      disabled={busy}
                      onClick={() =>
                        void run(async () => {
                          if (!safe?.safe_id) return;
                          assertSafeTestnet(proposal.chain_id);
                          const proof = await ownerProof();
                          const prepared = await ownerTypedData(token, safe.safe_id, proof, proposal.id);
                          const signed = await wallet.signTypedData(prepared.typed_data as unknown as SignTypedDataParams, {
                            address: proof.address,
                          });
                          await ownerSignProposal(token, safe.safe_id, proof, proposal.id, signed.signature);
                          await openOwnerView();
                          return 'Your Safe signature is recorded. It does not move funds until the transaction is executed.';
                        })
                      }
                    >
                      Sign with this wallet
                    </Button>
                  ) : null}
                  {proposal.rheza_will_execute && proposal.status === 'signed' ? (
                    <Button
                      size="small"
                      variant="contained"
                      disabled={busy}
                      onClick={() =>
                        void run(async () => {
                          if (!safe?.safe_id) return;
                          const proof = await ownerProof();
                          if (pendingExecution?.proposalId === proposal.id) {
                            const recorded = await ownerRecordExecution(token, safe.safe_id, proof, proposal.id, pendingExecution.hash);
                            setPendingExecution(null);
                            await openOwnerView();
                            return recorded.reason;
                          }
                          const call = await ownerExecutionCall(token, safe.safe_id, proof, proposal.id);
                          if (!call.execution) throw new Error('This proposal has no execution call.');
                          const hash = await send(call.execution);
                          setPendingExecution({ proposalId: proposal.id, hash });
                          const recorded = await ownerRecordExecution(token, safe.safe_id, proof, proposal.id, hash);
                          setPendingExecution(null);
                          await openOwnerView();
                          return recorded.reason;
                        })
                      }
                    >
                      {pendingExecution?.proposalId === proposal.id ? 'Record the execution already sent' : 'Execute with this wallet'}
                    </Button>
                  ) : null}
                </Stack>
              </Stack>
            );
          })}
        </Box>
      ) : null}
    </Box>
  );
});
