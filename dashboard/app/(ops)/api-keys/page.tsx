'use client';

import { FormEvent, useCallback, useEffect, useState } from 'react';

import { Topbar } from '@/components/Topbar';
import { Badge } from '@/components/ui/Badge';
import { Card } from '@/components/ui/Card';
import { Table } from '@/components/ui/Table';
import { AdminApiError, adminFetch } from '@/lib/adminApi';

interface IntegratorRow {
  id: string;
  name: string;
  status: string;
  api_key_prefix: string;
  created_at: string;
}

interface SecretOncePayload extends IntegratorRow {
  credentials: {
    api_key: string;
    api_secret: string;
  };
}

export default function ApiKeysPage() {
  const [items, setItems] = useState<IntegratorRow[]>([]);
  const [note, setNote] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [revealed, setRevealed] = useState<SecretOncePayload | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      const payload = await adminFetch<{ items: IntegratorRow[]; note: string }>('/v1/admin/integrators');
      setItems(payload.items);
      setNote(payload.note);
    } catch (err) {
      setError(err instanceof AdminApiError ? err.message : 'Failed to load integrators');
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const onCreate = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const created = await adminFetch<SecretOncePayload>('/v1/admin/integrators', {
        method: 'POST',
        body: JSON.stringify({ name: name.trim() }),
      });
      setRevealed(created);
      setName('');
      await load();
    } catch (err) {
      setError(err instanceof AdminApiError ? err.message : 'Failed to create integrator');
    } finally {
      setBusy(false);
    }
  };

  const onRotate = async (id: string) => {
    setBusy(true);
    setError(null);
    try {
      const rotated = await adminFetch<SecretOncePayload>(`/v1/admin/integrators/${id}/rotate`, {
        method: 'POST',
        body: JSON.stringify({}),
      });
      setRevealed(rotated);
      await load();
    } catch (err) {
      setError(err instanceof AdminApiError ? err.message : 'Failed to rotate key');
    } finally {
      setBusy(false);
    }
  };

  const onRevoke = async (id: string) => {
    setBusy(true);
    setError(null);
    try {
      await adminFetch(`/v1/admin/integrators/${id}/revoke`, {
        method: 'POST',
        body: JSON.stringify({}),
      });
      await load();
    } catch (err) {
      setError(err instanceof AdminApiError ? err.message : 'Failed to revoke integrator');
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="main">
      <Topbar
        title="API Keys"
        subtitle="Partner Server API credentials. HMAC is required in sandbox and live. Secrets are shown once."
      />
      {error ? <p className="card__hint">{error}</p> : null}
      {revealed ? (
        <Card
          title="Copy these now"
          hint="The secret is not stored in plaintext and will not be shown again. Sign Server API requests with X-Api-Key, X-Timestamp, and X-Signature."
        >
          <label className="field">
            API key
            <input readOnly value={revealed.credentials.api_key} />
          </label>
          <label className="field">
            API secret
            <input readOnly value={revealed.credentials.api_secret} />
          </label>
          <button
            className="btn btn--primary"
            type="button"
            onClick={() => {
              void navigator.clipboard.writeText(
                `${revealed.credentials.api_key}\n${revealed.credentials.api_secret}`,
              );
            }}
          >
            Copy both
          </button>{' '}
          <button className="btn" type="button" onClick={() => setRevealed(null)}>
            I copied this
          </button>
        </Card>
      ) : null}
      <Card title="Create integrator">
        <form className="field" onSubmit={(event) => void onCreate(event)}>
          <label htmlFor="integrator-name">Name</label>
          <input
            id="integrator-name"
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder="Acme Payments"
          />
          <button className="btn btn--primary" type="submit" disabled={busy || name.trim().length === 0}>
            {busy ? 'Working…' : 'Create and show key once'}
          </button>
        </form>
      </Card>
      <Card title="Integrators" hint={note ?? undefined}>
        <Table
          headers={['Name', 'Prefix', 'Status', 'Created', '']}
          rows={items.map((row) => [
            row.name,
            row.api_key_prefix || '—',
            <Badge key={`${row.id}-s`} status={row.status} />,
            new Date(row.created_at).toLocaleString(),
            <span key={`${row.id}-a`}>
              <button
                className="btn"
                type="button"
                disabled={busy || row.status !== 'active'}
                onClick={() => void onRotate(row.id)}
              >
                Rotate
              </button>{' '}
              <button
                className="btn"
                type="button"
                disabled={busy || row.status !== 'active'}
                onClick={() => void onRevoke(row.id)}
              >
                Revoke
              </button>
            </span>,
          ])}
        />
      </Card>
    </main>
  );
}
