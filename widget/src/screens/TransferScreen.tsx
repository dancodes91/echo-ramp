import { useCallback, useEffect, useState } from 'react';

import type { ApiClient } from '../api/client.js';
import { Alert, Button, Card, Field, PoweredByRipple, Select, TextInput } from '../components/ui.js';
import { usePalisadeWallet } from '../hooks/usePalisadeWallet.js';
import { isDemoSession, randomTxHash } from '../lib/demo-defaults.js';
import { plainAmount } from '../lib/format.js';
import { isPalisadeConfigured } from '../lib/palisade.js';
import {
  initialW2wTxHashPrefill,
  shouldPreferW2wPalisadeFlow,
  shouldShowW2wHashFallback,
} from '../lib/w2w-transfer-ui.js';
import {
  buildRlusdPayment,
  buildRlusdTrustSet,
  checkAccountReadiness,
  fundAddressViaFaucet,
  hasSufficientIouBalance,
  prepareEncodedTransaction,
  resolveWidgetXrplConfig,
  RLUSD_TESTNET_FAUCET_URL,
  type AccountReadiness,
} from '../lib/xrpl-payment.js';
import type { AccountSummary, ClientSession, TransferResponse } from '../types.js';

interface TransferScreenProps {
  api: ApiClient;
  session: ClientSession;
  accounts?: AccountSummary[];
  onRefresh: () => Promise<void>;
}

interface PaymentInstructions {
  transfer_id: string;
  network: string;
  ws_url: string;
  source_address: string;
  destination: string;
  destination_tag: number | null;
  memo: string | null;
  amount: string;
  currency: string;
  issuer: string;
  asset: string;
  faucet_enabled: boolean;
}

type PrepRole = 'source' | 'destination';

export function TransferScreen({ api, session, accounts = [], onRefresh }: TransferScreenProps) {
  const palisade = usePalisadeWallet();
  const demo = isDemoSession(session);
  const [transfer, setTransfer] = useState<TransferResponse | null>(null);
  const [amount, setAmount] = useState(plainAmount(session.amount));
  const [txHash, setTxHash] = useState(() =>
    initialW2wTxHashPrefill({
      demoSession: demo,
      palisadeConfigured: isPalisadeConfigured(),
      randomTxHash,
    }),
  );
  const [manualFallback, setManualFallback] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [instructions, setInstructions] = useState<PaymentInstructions | null>(null);
  const [prepRole, setPrepRole] = useState<PrepRole>('source');
  const [sourceReadiness, setSourceReadiness] = useState<AccountReadiness | null>(null);
  const [destReadiness, setDestReadiness] = useState<AccountReadiness | null>(null);
  const sessionAccountId = session.account?.id ?? session.account_id ?? accounts.find((a) => a.active)?.account_id ?? '';
  const [sourceAccountId, setSourceAccountId] = useState(sessionAccountId);
  const [destAccountId, setDestAccountId] = useState(
    accounts.find((account) => account.account_id !== sessionAccountId)?.account_id ?? sessionAccountId,
  );
  const [sourceWallets, setSourceWallets] = useState(session.wallets);
  const [destWallets, setDestWallets] = useState(session.wallets);
  const [sourceWalletId, setSourceWalletId] = useState(session.wallets[0]?.id ?? '');
  const [destWalletId, setDestWalletId] = useState(session.wallets[1]?.id ?? '');

  useEffect(() => {
    if (sessionAccountId && !sourceAccountId) {
      setSourceAccountId(sessionAccountId);
    }
  }, [sessionAccountId, sourceAccountId]);

  useEffect(() => {
    if (!destAccountId && accounts.length > 0) {
      const other = accounts.find((account) => account.account_id !== sessionAccountId);
      setDestAccountId(other?.account_id ?? sessionAccountId);
    }
  }, [accounts, destAccountId, sessionAccountId]);

  useEffect(() => {
    let cancelled = false;
    const load = async (accountId: string, role: 'source' | 'destination') => {
      if (!accountId) {
        return;
      }
      const result = await api.listAccountWallets(accountId);
      if (cancelled) {
        return;
      }
      if (role === 'source') {
        setSourceWallets(result.wallets);
        setSourceWalletId((current) =>
          result.wallets.some((wallet) => wallet.id === current) ? current : (result.wallets[0]?.id ?? ''),
        );
      } else {
        setDestWallets(result.wallets);
        setDestWalletId((current) =>
          result.wallets.some((wallet) => wallet.id === current) ? current : (result.wallets[0]?.id ?? ''),
        );
      }
    };
    if (sourceAccountId) {
      void load(sourceAccountId, 'source');
    }
    if (destAccountId) {
      void load(destAccountId, 'destination');
    } else if (session.wallets.length > 1) {
      setDestWallets(session.wallets);
      setDestWalletId(session.wallets[1]?.id ?? '');
    }
    return () => {
      cancelled = true;
    };
  }, [api, destAccountId, sourceAccountId, session.wallets.length]);

  const source = sourceWallets.find((wallet) => wallet.id === sourceWalletId) ?? session.wallets[0];
  const destination =
    destWallets.find((wallet) => wallet.id === destWalletId) ??
    session.wallets.find((wallet) => wallet.id !== source?.id) ??
    session.wallets[1];
  const expectedAddress =
    prepRole === 'source' ? instructions?.source_address : instructions?.destination;
  const connectedMatches =
    Boolean(palisade.wallet?.Address) &&
    Boolean(expectedAddress) &&
    palisade.wallet!.Address === expectedAddress;
  // Cookie probe is advisory only — do not hide the Palisade A→B path when it fails.
  const preferPalisade = shouldPreferW2wPalisadeFlow({
    palisadeConfigured: palisade.configured,
    manualFallback,
  });
  const submitting = palisade.status === 'submitting';
  const connecting = palisade.status === 'connecting';
  const sourceReady = sourceReadiness?.status === 'ready';
  const destReady = destReadiness?.status === 'ready';
  const sourceHasRlusd =
    sourceReadiness?.status === 'ready' &&
    Boolean(instructions) &&
    hasSufficientIouBalance(sourceReadiness.iouBalance, instructions!.amount);
  const activeReadiness = prepRole === 'source' ? sourceReadiness : destReadiness;
  const transferOpen =
    Boolean(transfer) && transfer!.status !== 'completed' && transfer!.status !== 'failed';

  const refreshReadiness = useCallback(
    async (instr: PaymentInstructions, address: string, role: PrepRole) => {
      const result = await checkAccountReadiness({
        wsUrl: instr.ws_url,
        address,
        currency: instr.currency,
        issuer: instr.issuer,
      });
      if (role === 'source') {
        setSourceReadiness(result);
      } else {
        setDestReadiness(result);
      }
      return result;
    },
    [],
  );

  useEffect(() => {
    if (!transferOpen || !transfer || !preferPalisade) {
      return;
    }
    let cancelled = false;
    void (async () => {
      try {
        const instr = await api.getTransferPaymentInstructions(transfer.transfer_id);
        if (cancelled) {
          return;
        }
        setInstructions(instr);
        setError(null);
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Failed to load payment instructions');
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [api, transfer, transferOpen, preferPalisade]);

  // Readiness is per registered address — do not require a live Palisade session.
  // That keeps Fund / trust-line CTAs visible after disconnect when switching roles.
  useEffect(() => {
    if (!instructions) {
      return;
    }
    let cancelled = false;
    void (async () => {
      const [sourceResult, destResult] = await Promise.all([
        checkAccountReadiness({
          wsUrl: instructions.ws_url,
          address: instructions.source_address,
          currency: instructions.currency,
          issuer: instructions.issuer,
        }),
        checkAccountReadiness({
          wsUrl: instructions.ws_url,
          address: instructions.destination,
          currency: instructions.currency,
          issuer: instructions.issuer,
        }),
      ]);
      if (cancelled) {
        return;
      }
      setSourceReadiness(sourceResult);
      setDestReadiness(destResult);
    })();
    return () => {
      cancelled = true;
    };
  }, [instructions]);

  useEffect(() => {
    if (!instructions || !connectedMatches || !palisade.wallet) {
      return;
    }
    let cancelled = false;
    void (async () => {
      await refreshReadiness(instructions, palisade.wallet!.Address, prepRole);
      if (cancelled) {
        return;
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [instructions, connectedMatches, palisade.wallet, prepRole, refreshReadiness]);

  const initiate = async () => {
    if (!source || !destination) {
      setError('Two wallets are required.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const created = await api.initiateTransfer({
        source_wallet_id: source.id,
        destination_wallet_id: destination.id,
        amount,
      });
      setTransfer(created);
      // Prefer whichever registered wallet is already signed in; otherwise start at source.
      const live = palisade.wallet?.Address;
      if (live && live === destination.address) {
        setPrepRole('destination');
      } else {
        setPrepRole('source');
      }
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to initiate transfer');
    } finally {
      setBusy(false);
    }
  };

  const confirmWithHash = async (hash: string) => {
    if (!transfer) {
      return;
    }
    const trimmed = hash.trim();
    if (trimmed.length < 8) {
      setError('Paste the XRPL transaction hash from the broadcast step (at least 8 characters).');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const updated = await api.confirmTransfer(transfer.transfer_id, trimmed);
      setTransfer(updated);
      if (updated.status === 'failed') {
        setError(
          'On-chain verification failed — the transaction was not found on XRPL or does not match this transfer.',
        );
      }
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to confirm transfer');
      try {
        const fresh = await api.getTransfer(transfer.transfer_id);
        setTransfer(fresh);
      } catch {
        // keep existing state
      }
    } finally {
      setBusy(false);
    }
  };

  const fundTestWallet = async () => {
    if (!instructions || !expectedAddress) {
      return;
    }
    const cfg = resolveWidgetXrplConfig({
      network: instructions.network,
      wsUrl: instructions.ws_url,
      currency: instructions.currency,
      issuer: instructions.issuer,
      faucetEnabled: instructions.faucet_enabled,
    });
    if (!cfg.faucetEnabled || !cfg.faucetUrl) {
      setError('Testnet faucet funding is disabled for this network.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await fundAddressViaFaucet({
        faucetUrl: cfg.faucetUrl,
        address: expectedAddress,
      });
      await new Promise((r) => setTimeout(r, 2500));
      await refreshReadiness(instructions, expectedAddress, prepRole);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to fund test wallet');
    } finally {
      setBusy(false);
    }
  };

  const approveTrustline = async () => {
    if (!instructions || !palisade.wallet?.PublicKey || !connectedMatches) {
      setError('Connect the matching passkey wallet before approving the RLUSD trust line.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const trustSet = buildRlusdTrustSet({
        account: palisade.wallet.Address,
        publicKey: palisade.wallet.PublicKey,
        currency: instructions.currency,
        issuer: instructions.issuer,
      });
      const { signingPayload } = await prepareEncodedTransaction(instructions.ws_url, trustSet);
      await palisade.submitEncodedTransaction(signingPayload);
      await new Promise((r) => setTimeout(r, 2000));
      await refreshReadiness(instructions, palisade.wallet.Address, prepRole);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to set RLUSD trust line');
    } finally {
      setBusy(false);
    }
  };

  const switchPrepRole = (role: PrepRole) => {
    setError(null);
    if (role === prepRole) {
      return;
    }
    setPrepRole(role);
    const target =
      role === 'source' ? instructions?.source_address : instructions?.destination;
    // Keep the session when the already-connected passkey is the one we need.
    if (palisade.wallet?.Address && target && palisade.wallet.Address === target) {
      return;
    }
    if (palisade.wallet || palisade.status === 'connected' || palisade.status === 'connecting') {
      palisade.disconnect();
    }
  };

  const refreshActiveReadiness = async () => {
    if (!instructions || !expectedAddress) {
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await refreshReadiness(instructions, expectedAddress, prepRole);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to refresh account status');
    } finally {
      setBusy(false);
    }
  };

  const approveAndSend = async () => {
    if (!transfer || !instructions || !palisade.wallet?.PublicKey) {
      return;
    }
    if (palisade.wallet.Address !== instructions.source_address) {
      setError('Connect the source wallet before approving the RLUSD payment.');
      setPrepRole('source');
      return;
    }
    if (!destReady) {
      setError('Prepare the destination wallet (fund + RLUSD trust line) before sending.');
      return;
    }
    if (
      sourceReadiness?.status === 'ready' &&
      !hasSufficientIouBalance(sourceReadiness.iouBalance, instructions.amount)
    ) {
      setError(
        `Source wallet has ${sourceReadiness.iouBalance} RLUSD but this transfer needs ${instructions.amount}. ` +
          `Get testnet RLUSD at ${RLUSD_TESTNET_FAUCET_URL} (XRP faucet alone is not enough).`,
      );
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const payment = buildRlusdPayment({
        account: palisade.wallet.Address,
        publicKey: palisade.wallet.PublicKey,
        destination: instructions.destination,
        amount: instructions.amount,
        currency: instructions.currency,
        issuer: instructions.issuer,
        destinationTag: instructions.destination_tag,
        memo: instructions.memo,
      });
      const { signingPayload } = await prepareEncodedTransaction(instructions.ws_url, payment);
      const approved = await palisade.submitEncodedTransaction(signingPayload);
      const hash = approved.transactionId?.trim() ?? '';
      if (hash.length < 8) {
        throw new Error('Wallet approved the send but did not return a transaction id.');
      }
      setTxHash(hash);
      const updated = await api.confirmTransfer(transfer.transfer_id, hash);
      setTransfer(updated);
      if (updated.status === 'failed') {
        setError(
          'On-chain verification failed — the transaction was not found on XRPL or does not match this transfer.',
        );
      }
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to approve and send');
      try {
        const fresh = await api.getTransfer(transfer.transfer_id);
        setTransfer(fresh);
      } catch {
        // keep existing state
      }
    } finally {
      setBusy(false);
    }
  };

  const restart = () => {
    setTransfer(null);
    setTxHash(
      initialW2wTxHashPrefill({
        demoSession: demo,
        palisadeConfigured: isPalisadeConfigured(),
        randomTxHash,
      }),
    );
    setError(null);
    setInstructions(null);
    setSourceReadiness(null);
    setDestReadiness(null);
    setPrepRole('source');
    setManualFallback(false);
  };

  const showPalisadePath = transferOpen && preferPalisade && Boolean(instructions);
  const showHashFallback = shouldShowW2wHashFallback({
    transferOpen,
    preferPalisade,
    manualFallback,
    instructionsLoaded: Boolean(instructions),
    instructionsError: Boolean(error) && !instructions,
  });
  const canSend =
    showPalisadePath &&
    sourceReady &&
    destReady &&
    sourceHasRlusd &&
    connectedMatches &&
    prepRole === 'source' &&
    Boolean(palisade.wallet?.PublicKey);

  return (
    <Card title="Wallet-to-wallet transfer">
      <Alert variant="info">
        Send {session.source_asset} from your source wallet to your destination wallet on XRPL. You
        broadcast the transaction — Rheza verifies and records it.
      </Alert>
      {accounts.length > 1 && !transfer && (
        <>
          <Field label="Source account">
            <Select value={sourceAccountId} onChange={(e) => setSourceAccountId(e.target.value)}>
              {accounts.map((account) => (
                <option key={account.account_id} value={account.account_id}>
                  {account.display_name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Source wallet">
            <Select value={sourceWalletId} onChange={(e) => setSourceWalletId(e.target.value)}>
              {sourceWallets.map((wallet) => (
                <option key={wallet.id} value={wallet.id}>
                  {wallet.address}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Destination account">
            <Select value={destAccountId} onChange={(e) => setDestAccountId(e.target.value)}>
              {accounts.map((account) => (
                <option key={account.account_id} value={account.account_id}>
                  {account.display_name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Destination wallet">
            <Select value={destWalletId} onChange={(e) => setDestWalletId(e.target.value)}>
              {destWallets.map((wallet) => (
                <option key={wallet.id} value={wallet.id}>
                  {wallet.address}
                </option>
              ))}
            </Select>
          </Field>
        </>
      )}
      <p className="echo-muted">
        From: <span className="echo-code">{source?.address}</span>
      </p>
      <p className="echo-muted">
        To: <span className="echo-code">{destination?.address}</span>
      </p>

      {!transfer && (
        <>
          <Field label="Amount">
            <TextInput value={amount} onChange={(e) => setAmount(e.target.value)} />
          </Field>
          <Button onClick={() => void initiate()} disabled={busy}>
            {busy ? 'Starting…' : 'Start transfer'}
          </Button>
        </>
      )}

      {showPalisadePath && instructions && (
        <div className="echo-stack">
          {palisade.cookiesBlocked && (
            <Alert variant="info">
              This browser may block wallet cookies in an iframe. Passkey connect often still works —
              if it fails, open the widget at http://127.0.0.1:5173 directly or allow cookies.
            </Alert>
          )}
          <Alert variant="info">
            Registration only saved the addresses. Funding, trust lines, and the RLUSD payment need a
            live passkey session for the wallet you are preparing — sign in again when prompted
            (source and destination use different passkeys).
          </Alert>
          <Alert variant="info">
            Testnet faucet funds XRP only. After the source trust line is set, get RLUSD from{' '}
            <a href={RLUSD_TESTNET_FAUCET_URL} target="_blank" rel="noreferrer">
              tryrlusd.com
            </a>{' '}
            before approving the payment.
          </Alert>

          <div className="echo-btn-stack">
            <Button
              variant={prepRole === 'source' ? 'primary' : 'secondary'}
              onClick={() => switchPrepRole('source')}
              disabled={busy || submitting}
            >
              Source wallet {sourceReady ? '✓' : ''}
            </Button>
            <Button
              variant={prepRole === 'destination' ? 'primary' : 'secondary'}
              onClick={() => switchPrepRole('destination')}
              disabled={busy || submitting}
            >
              Destination wallet {destReady ? '✓' : ''}
            </Button>
            <Button
              variant="secondary"
              onClick={() => void refreshActiveReadiness()}
              disabled={busy || submitting || !expectedAddress}
            >
              Refresh status
            </Button>
          </div>

          <p className="echo-hint">
            {prepRole === 'source'
              ? 'Connect the source passkey, fund XRP if needed, then approve the RLUSD trust line.'
              : 'Connect the destination passkey and approve its RLUSD trust line so it can receive.'}
          </p>

          {!connectedMatches && (
            <div className="echo-section">
              <div className="echo-btn-stack">
                <Button
                  onClick={() => palisade.connect('connect')}
                  disabled={busy || connecting || submitting}
                >
                  {connecting
                    ? 'Connecting…'
                    : prepRole === 'source'
                      ? 'Connect source wallet'
                      : 'Connect destination wallet'}
                </Button>
                {connecting && (
                  <Button variant="secondary" onClick={() => palisade.reset()} disabled={busy}>
                    Cancel
                  </Button>
                )}
              </div>
              <PoweredByRipple />
              {palisade.error && <Alert variant="error">{palisade.error}</Alert>}
              {palisade.wallet && !connectedMatches && (
                <Alert variant="error">
                  Connected {palisade.wallet.Address} — switch to{' '}
                  <span className="echo-code">{expectedAddress}</span>.
                </Alert>
              )}
            </div>
          )}

          {activeReadiness == null && expectedAddress && (
            <p className="echo-muted">Checking account on XRPL…</p>
          )}

          {activeReadiness?.status === 'needs_activation' ||
          activeReadiness?.status === 'needs_funding' ? (
            <Alert variant="info">
              This wallet needs a small amount of XRP on {instructions.network} before it can hold
              RLUSD.
              {activeReadiness.status === 'needs_funding'
                ? ` Balance ${activeReadiness.balanceXrp} XRP (need ~${activeReadiness.minReserveXrp}).`
                : ' The account is not activated on the ledger yet.'}
            </Alert>
          ) : null}
          {activeReadiness?.status === 'needs_trustline' ? (
            <Alert variant="info">
              RLUSD requires a trust line to the issuer before this wallet can send or receive it.
              {!connectedMatches
                ? ' Connect the matching passkey below to approve the trust line.'
                : ''}
            </Alert>
          ) : null}
          {activeReadiness?.status === 'error' ? (
            <Alert variant="error">{activeReadiness.message}</Alert>
          ) : null}
          {activeReadiness?.status === 'ready' ? (
            <Alert variant="info">
              {prepRole === 'source' ? 'Source' : 'Destination'} wallet is ready for RLUSD on{' '}
              {instructions.network}
              {prepRole === 'source'
                ? ` · balance ${activeReadiness.iouBalance} RLUSD`
                : ''}
              .
            </Alert>
          ) : null}

          {sourceReady && destReady && !sourceHasRlusd && (
            <Alert variant="error">
              Source has{' '}
              {sourceReadiness?.status === 'ready' ? sourceReadiness.iouBalance : '0'} RLUSD but
              needs {instructions.amount}. Fund it at{' '}
              <a href={RLUSD_TESTNET_FAUCET_URL} target="_blank" rel="noreferrer">
                tryrlusd.com
              </a>
              , then click Refresh status.
            </Alert>
          )}

          {(activeReadiness?.status === 'needs_activation' ||
            activeReadiness?.status === 'needs_funding') &&
            instructions.faucet_enabled && (
              <Button onClick={() => void fundTestWallet()} disabled={busy || submitting}>
                {busy ? 'Funding…' : 'Fund test wallet (XRP)'}
              </Button>
            )}

          {activeReadiness?.status === 'needs_trustline' && connectedMatches && (
            <Button onClick={() => void approveTrustline()} disabled={busy || submitting}>
              {submitting || busy ? 'Waiting for passkey…' : 'Approve RLUSD trust line'}
            </Button>
          )}
          {activeReadiness?.status === 'needs_trustline' && !connectedMatches && (
            <p className="echo-hint">
              Connect the {prepRole} passkey first, then approve the RLUSD trust line.
            </p>
          )}

          {canSend && (
            <Button onClick={() => void approveAndSend()} disabled={busy || submitting}>
              {submitting || busy ? 'Waiting for passkey…' : 'Approve & send RLUSD with passkey'}
            </Button>
          )}

          {submitting && (
            <div className="echo-stack">
              <Alert variant="info">
                Complete approval in the Palisade window (passkey). If the window stays on
                &quot;Processing&quot;, allow pop-ups, then reconnect the source wallet and retry.
              </Alert>
              <Button variant="secondary" onClick={() => palisade.reset()} disabled={busy}>
                Cancel approval
              </Button>
            </div>
          )}

          {palisade.error && <Alert variant="error">{palisade.error}</Alert>}

          {sourceReady && destReady && prepRole === 'destination' && (
            <Button variant="secondary" onClick={() => switchPrepRole('source')} disabled={busy}>
              Back to source to send
            </Button>
          )}

          <Button variant="secondary" onClick={() => setManualFallback(true)} disabled={busy}>
            Paste transaction hash instead
          </Button>
        </div>
      )}

      {transferOpen && preferPalisade && !instructions && !error && (
        <p className="echo-muted">Loading payment instructions…</p>
      )}

      {showHashFallback && (
        <>
          <p className="echo-muted">Status: {transfer!.status}</p>
          <Field label="Transaction hash">
            <TextInput
              value={txHash}
              onChange={(e) => setTxHash(e.target.value)}
              placeholder="After you send on XRPL"
            />
          </Field>
          <Button
            onClick={() => void confirmWithHash(txHash)}
            disabled={busy || txHash.trim().length < 8}
          >
            {busy ? 'Verifying…' : 'Confirm on-chain send'}
          </Button>
          {manualFallback && palisade.configured && (
            <Button variant="secondary" onClick={() => setManualFallback(false)} disabled={busy}>
              Back to passkey send
            </Button>
          )}
        </>
      )}

      {error && <Alert variant="error">{error}</Alert>}
      {transfer?.status === 'completed' && (
        <Alert variant="info">
          Transfer completed
          {transfer.tx_hash ? (
            <>
              {' '}
              — <span className="echo-code">{transfer.tx_hash}</span>
            </>
          ) : null}
        </Alert>
      )}
      {transfer?.status === 'failed' && (
        <Button onClick={restart} disabled={busy}>
          Start a new transfer
        </Button>
      )}
    </Card>
  );
}
