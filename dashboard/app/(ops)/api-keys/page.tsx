'use client';

import { useCallback, useEffect, useState } from 'react';

import { Topbar } from '@/components/Topbar';
import { Badge } from '@/components/ui/Badge';
import { Card } from '@/components/ui/Card';
import { Table } from '@/components/ui/Table';
import { AdminApiError, adminFetch } from '@/lib/adminApi';

interface IntegratorRow {
  id: string;
  name: string;
  status: string;
  api_key_prefix: string | null;
  created_at: string;
}

interface CredentialPayload {
  id: string;
  name: string;
  status: string;
  api_key_prefix: string | null;
  created_at: string;
  credentials: {
    api_key: string;
    api_secret: string;
  };
}

export default function ApiKeysPage() {
  const [items, setItems] = useState<IntegratorRow[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [once, setOnce] = useState<CredentialPayload | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      const payload = await adminFetch<{ items: IntegratorRow[] }>('/v1/admin/integrators');
      setItems(payload.items);
    } catch (err) {
      setError(err instanceof AdminApiError ? err.message : 'Failed to load integrators');
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const create = async () => {
    setBusy(true);
    setError(null);
    try {
      const created = await adminFetch<CredentialPayload>('/v1/admin/integrators', {
        method: 'POST',
        body: JSON.stringify({ name }),
      });
      setOnce(created);
      setName('');
      await load();
    } catch (err) {
      setError(err instanceof AdminApiError ? err.message : 'Failed to create integrator');
    } finally {
      setBusy(false);
    }
  };

  const rotate = async (id: string) => {
    setBusy(true);
    setError(null);
    try {
      const rotated = await adminFetch<CredentialPayload>(`/v1/admin/integrators/${id}/keys/rotate`, {
        method: 'POST',
      });
      setOnce(rotated);
      await load();
    } catch (err) {
      setError(err instanceof AdminApiError ? err.message : 'Failed to rotate key');
    } finally {
      setBusy(false);
    }
  };

  const revoke = async (id: string) => {
    setBusy(true);
    setError(null);
    try {
      await adminFetch(`/v1/admin/integrators/${id}/revoke`, { method: 'POST' });
      await load();
    } catch (err) {
      setError(err instanceof AdminApiError ? err.message : 'Failed to revoke integrator');
    } finally {
      setBusy(false);
    }
  };

  const copy = async (value: string) => {
    await navigator.clipboard.writeText(value);
  };

  return (
    <main className="main">
      <Topbar
        title="API Keys"
        subtitle="Create, rotate, and revoke partner Server API credentials. Plaintext secrets are shown once."
      />
      {error ? <p className="card__hint">{error}</p> : null}

      {once ? (
        <Card title="Copy these credentials now" hint="The secret is never shown again.">
          <p>
            <strong>{once.name}</strong> · prefix {once.api_key_prefix}
          </p>
          <p className="card__hint">API key</p>
          <code>{once.credentials.api_key}</code>
          <button className="btn btn--secondary" type="button" onClick={() => void copy(once.credentials.api_key)}>
            Copy key
          </button>
          <p className="card__hint">API secret (HMAC)</p>
          <code>{once.credentials.api_secret}</code>
          <button className="btn btn--secondary" type="button" onClick={() => void copy(once.credentials.api_secret)}>
            Copy secret
          </button>
          <div className="btn-stack">
            <button className="btn btn--primary" type="button" onClick={() => setOnce(null)}>
              I have copied the secret
            </button>
          </div>
        </Card>
      ) : null}

      <Card title="Create integrator">
        <form
          onSubmit={(event) => {
            event.preventDefault();
            void create();
          }}
        >
          <label>
            Name
            <input
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder="Acme Payments"
              required
            />
          </label>
          <button className="btn btn--primary" type="submit" disabled={busy || name.trim().length === 0}>
            Create and show secret once
          </button>
        </form>
      </Card>

      <Card title="Integrators" hint="HMAC signing is required in sandbox and live. Prefix only — never the secret.">
        <Table
          headers={['Name', 'Prefix', 'Status', 'Created', '']}
          rows={items.map((row) => [
            row.name,
            row.api_key_prefix || '—',
            <Badge key={`${row.id}-s`} status={row.status} />,
            new Date(row.created_at).toLocaleString(),
            <span key={`${row.id}-a`} className="btn-stack">
              <button
                className="btn btn--secondary"
                type="button"
                disabled={busy || row.status !== 'active'}
                onClick={() => void rotate(row.id)}
              >
                Rotate
              </button>
              <button
                className="btn btn--secondary"
                type="button"
                disabled={busy || row.status !== 'active'}
                onClick={() => void revoke(row.id)}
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
