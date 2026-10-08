import { useFiatOnramp } from '@privy-io/react-auth';
import { useEffect, useState } from 'react';

import type { ApiClient } from '../../api/client.js';
import type { DepositAccount, PayoutAccount } from '../../api/rails-types.js';
import { Alert, Button, Card, ConfirmDialog, Field, Select, TextInput } from '../../components/ui.js';
import { isValidAmount } from '../../lib/amount.js';
import { clearPayoutAttempt, payoutAttemptFor } from '../../lib/idempotency-attempt.js';
import { readLastUsed, writeLastUsed } from '../../lib/lastUsed.js';
import { isPrivyConfigured } from '../../lib/privy/env.js';
import { useEchoPrivyWallet } from '../../lib/privy/useEchoPrivyWallet.js';
import { InstructionCard } from './InstructionCard.js';

const CARD_ASSETS = ['usd', 'eur', 'gbp'] as const;

function asCardAssets(assets: string[]): Array<(typeof CARD_ASSETS)[number]> {
  const allowed = new Set<string>(CARD_ASSETS);
  return assets
    .map((asset) => asset.toLowerCase())
    .filter((asset): asset is (typeof CARD_ASSETS)[number] => allowed.has(asset));
}

function asCaip2(chain: string): `${string}:${string}` {
  return chain.includes(':') ? (chain as `${string}:${string}`) : `eip155:${chain}`;
}

export function PrivyFundingScreen({
  api,
  accountId,
  direction,
}: {
  api: ApiClient;
  accountId: string;
  direction: 'onramp' | 'offramp';
}) {
  if (!isPrivyConfigured()) {
    return (
      <Card title="Privy Bridge / card">
        <Alert variant="info">
          Wallet funding is not enabled on this widget origin. Other rails remain selectable.
        </Alert>
      </Card>
    );
  }
  return <ConfiguredPrivyFundingScreen api={api} accountId={accountId} direction={direction} />;
}

function ConfiguredPrivyFundingScreen({
  api,
  accountId,
  direction,
}: {
  api: ApiClient;
  accountId: string;
  direction: 'onramp' | 'offramp';
}) {
  const privy = useEchoPrivyWallet();
  const { fund: fundCard } = useFiatOnramp();
  const [amount, setAmount] = useState('100.00');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmKind, setConfirmKind] = useState<'card' | 'cashout' | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [deposit, setDeposit] = useState<DepositAccount | null>(null);
  const [payoutAccounts, setPayoutAccounts] = useState<PayoutAccount[]>([]);
  const [selectedPayoutId, setSelectedPayoutId] = useState('');
  const [holderName, setHolderName] = useState('');
  const [accountNumber, setAccountNumber] = useState('');
  const [routingNumber, setRoutingNumber] = useState('');
  const [streetLine1, setStreetLine1] = useState('');
  const [city, setCity] = useState('');
  const [stateCode, setStateCode] = useState('');
  const [postalCode, setPostalCode] = useState('');
  const [hydrated, setHydrated] = useState(false);

  useEffect(() => {
    const saved = readLastUsed(accountId, 'bridge', {
      amount: '100.00',
      holderName: '',
      accountNumber: '',
      routingNumber: '',
      streetLine1: '',
      city: '',
      stateCode: '',
      postalCode: '',
    });
    if (saved.amount) {
      setAmount(saved.amount);
    }
    setHolderName(saved.holderName);
    setAccountNumber(saved.accountNumber);
    setRoutingNumber(saved.routingNumber);
    setStreetLine1(saved.streetLine1);
    setCity(saved.city);
    setStateCode(saved.stateCode);
    setPostalCode(saved.postalCode);
    setHydrated(true);
  }, [accountId]);

  useEffect(() => {
    if (!hydrated) {
      return;
    }
    writeLastUsed(accountId, 'bridge', {
      amount,
      holderName,
      accountNumber,
      routingNumber,
      streetLine1,
      city,
      stateCode,
      postalCode,
    });
  }, [accountId, amount, holderName, accountNumber, routingNumber, streetLine1, city, stateCode, postalCode, hydrated]);

  useEffect(() => {
    if (direction !== 'offramp') {
      return;
    }
    void api
      .listPayoutAccounts(accountId)
      .then((result) => {
        setPayoutAccounts(result.payout_accounts);
        setSelectedPayoutId((current) => current || result.payout_accounts[0]?.id || '');
      })
      .catch(() => undefined);
  }, [api, accountId, direction]);

  if (!privy.ready) {
    return (
      <Card title="Privy Bridge / card">
        <p className="echo-muted">Loading wallet…</p>
      </Card>
    );
  }

  if (!privy.authenticated) {
    return (
      <Card title="Privy Bridge / card">
        <Alert variant="info">Sign in with Privy to fund or cash out USDC on Base.</Alert>
        <Button onClick={() => void privy.login()}>Sign in</Button>
      </Card>
    );
  }

  const ensureWallet = async () => {
    await api.synchronizePrivyWallet(accountId);
  };

  const onCard = async () => {
    setBusy(true);
    setError(null);
    setDone(null);
    try {
      await ensureWallet();
      const onramp = await api.getCardOnramp(accountId);
      const result = await fundCard({
        source: { assets: asCardAssets(onramp.source.assets), defaultAsset: 'usd' },
        destination: { ...onramp.destination, chain: asCaip2(onramp.destination.chain) },
        environment: onramp.environment,
        defaultAmount: isValidAmount(amount) ? amount.trim() : undefined,
      });
      setDone(
        result.status === 'confirmed'
          ? 'Card onramp confirmed. USDC should arrive on Base.'
          : 'Card onramp submitted. USDC credits Base when the provider settles.',
      );
    } catch (err) {
      setError(
        /not enabled|not available|funding method|no funding methods|product(?:s)? (?:are|is) not configured|has not been enabled/i.test(
          (err instanceof Error ? err.message : '').toLowerCase(),
        )
          ? 'Card or bank is not enabled on this Privy app yet. Turn on Stripe onramp and Bridge in the Privy Dashboard, then retry.'
          : err instanceof Error
            ? err.message
            : 'Card funding failed',
      );
    } finally {
      setBusy(false);
    }
  };

  const onBank = async () => {
    setBusy(true);
    setError(null);
    try {
      await ensureWallet();
      setDeposit(await api.ensureDepositAccount(accountId, 'USD'));
      setDone('Standing bank details are ready. Send a transfer — no memo is required.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Bank funding failed');
    } finally {
      setBusy(false);
    }
  };

  const onRegisterPayout = async () => {
    if (!holderName.trim() || !accountNumber.trim() || !routingNumber.trim()) {
      setError('Enter the account holder, account number, and routing number.');
      return;
    }
    if (!streetLine1.trim() || !city.trim() || !stateCode.trim() || !postalCode.trim()) {
      setError('Enter street, city, state, and postal code. Placeholders are not accepted.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const created = await api.registerPayoutAccount(accountId, {
        rail: 'us_ach',
        currency: 'USD',
        country: 'USA',
        account_holder_name: holderName.trim(),
        details: {
          account_number: accountNumber.trim(),
          routing_number: routingNumber.trim(),
          checking_or_savings: 'checking',
        },
        address: {
          street_line_1: streetLine1.trim(),
          city: city.trim(),
          state: stateCode.trim().toUpperCase(),
          postal_code: postalCode.trim(),
          country: 'USA',
        },
      });
      setPayoutAccounts((current) => [created, ...current.filter((item) => item.id !== created.id)]);
      setSelectedPayoutId(created.id);
      setDone(`Bank destination ${created.masked_identifier} is ready.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not register the bank account');
    } finally {
      setBusy(false);
    }
  };

  const onCashOut = async () => {
    if (!isValidAmount(amount) || !selectedPayoutId) {
      setError('Enter an amount and select a bank destination.');
      return;
    }
    const fingerprint = `${accountId}:${selectedPayoutId}:${amount.trim()}`;
    setBusy(true);
    setError(null);
    try {
      await ensureWallet();
      const userToken = await privy.getAccessToken();
      if (!userToken) {
        throw new Error('Privy could not issue a user token to authorise this payout.');
      }
      const attempt = payoutAttemptFor(fingerprint, userToken);
      const action = await api.createPayout(accountId, {
        payout_account_id: selectedPayoutId,
        amount: amount.trim(),
        user_token: attempt.userToken,
        idempotency_key: attempt.key,
      });
      setDone(`${action.amount ?? amount} USDC payout ${action.status}.`);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Cash out failed';
      if (/sign in|user token/i.test(message)) {
        clearPayoutAttempt(fingerprint);
      }
      setError(message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card title="Privy Bridge / card">
      <Alert variant="info">
        Fast retail path via Privy Stripe/Bridge. All-in cost can be around 100bp. Rheza does not
        auto-pick a cheaper rail.
      </Alert>
      <Field label={direction === 'onramp' ? 'Fiat amount' : 'USDC amount'}>
        <TextInput value={amount} onChange={(event) => setAmount(event.target.value)} inputMode="decimal" />
      </Field>
      {error ? <Alert variant="error">{error}</Alert> : null}
      {done ? <Alert variant="success">{done}</Alert> : null}
      {direction === 'onramp' ? (
        <>
          <div className="echo-btn-stack">
            <Button onClick={() => setConfirmKind('card')} disabled={busy}>
              Add with card
            </Button>
            <Button variant="secondary" onClick={() => void onBank()} disabled={busy}>
              Show bank details
            </Button>
          </div>
        </>
      ) : (
        <>
          <Field label="Account holder">
            <TextInput value={holderName} onChange={(event) => setHolderName(event.target.value)} />
          </Field>
          <Field label="Account number">
            <TextInput value={accountNumber} onChange={(event) => setAccountNumber(event.target.value)} />
          </Field>
          <Field label="Routing number">
            <TextInput value={routingNumber} onChange={(event) => setRoutingNumber(event.target.value)} />
          </Field>
          <Field label="Street">
            <TextInput value={streetLine1} onChange={(event) => setStreetLine1(event.target.value)} />
          </Field>
          <Field label="City">
            <TextInput value={city} onChange={(event) => setCity(event.target.value)} />
          </Field>
          <Field label="State">
            <TextInput value={stateCode} onChange={(event) => setStateCode(event.target.value)} />
          </Field>
          <Field label="Postal code">
            <TextInput value={postalCode} onChange={(event) => setPostalCode(event.target.value)} />
          </Field>
          <Button variant="secondary" onClick={() => void onRegisterPayout()} disabled={busy}>
            Register bank destination
          </Button>
          {payoutAccounts.length > 0 ? (
            <Field label="Payout destination">
              <Select
                value={selectedPayoutId}
                onChange={(event) => setSelectedPayoutId(event.target.value)}
              >
                {payoutAccounts.map((account) => (
                  <option key={account.id} value={account.id}>
                    {account.masked_identifier}
                  </option>
                ))}
              </Select>
            </Field>
          ) : null}
          <Button onClick={() => setConfirmKind('cashout')} disabled={busy}>
            Cash out
          </Button>
        </>
      )}
      {deposit?.instruction ? <InstructionCard instruction={deposit.instruction} /> : null}
      <ConfirmDialog
        open={confirmKind !== null}
        busy={busy}
        confirmLabel={confirmKind === 'cashout' ? 'Cash out' : 'Open card checkout'}
        rows={
          confirmKind === 'cashout'
            ? [
                { label: 'Rail', value: 'Privy Bridge' },
                { label: 'Amount', value: `${amount} USDC` },
              ]
            : [
                { label: 'Rail', value: 'Privy card' },
                { label: 'Amount', value: amount },
                { label: 'Credits', value: 'USDC on Base' },
              ]
        }
        onClose={() => setConfirmKind(null)}
        onConfirm={() => {
          const kind = confirmKind;
          setConfirmKind(null);
          if (kind === 'cashout') {
            void onCashOut();
          } else {
            void onCard();
          }
        }}
      />
    </Card>
  );
}
