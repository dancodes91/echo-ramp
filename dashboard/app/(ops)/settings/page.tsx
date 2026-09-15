'use client';

import { useCallback, useEffect, useState } from 'react';

import { Topbar } from '@/components/Topbar';
import { Badge } from '@/components/ui/Badge';
import { Card } from '@/components/ui/Card';
import { Table } from '@/components/ui/Table';
import { AdminApiError, adminFetch, clearAdminKey } from '@/lib/adminApi';

interface SettingsResponse {
  environment: {
    node_env: string;
    adapter_mode: string;
    queue_enabled: boolean;
    enabled_providers: string[];
    enabled_chains: string[];
    primary_chain: string;
    admin_api_configured: boolean;
  };
  circuits: Array<{
    provider: string;
    state: string;
    failures: number;
    retryAfterMs: number;
  }>;
  privy_checklist: {
    privy_enabled: boolean;
    verification_key_configured: boolean;
    webhook_secret_configured: boolean;
    authorization_key_configured: boolean;
    notes: string[];
  };
}

export default function SettingsPage() {
  const [data, setData] = useState<SettingsResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      setData(await adminFetch<SettingsResponse>('/v1/admin/settings'));
    } catch (err) {
      setError(err instanceof AdminApiError ? err.message : 'Failed to load settings');
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const env = data?.environment;
  const checklist = data?.privy_checklist;

  return (
    <main className="main">
      <Topbar
        title="Settings"
        subtitle="Safe deployment snapshot, per-provider circuits, and the Privy production checklist. MFA and domain allowlists stay in the Privy Dashboard."
      />
      {error ? <p className="card__hint">{error}</p> : null}
      <div className="settings-grid">
        <Card title="Deployment">
          <p className="card__hint">
            {env
              ? `${env.node_env} · ${env.adapter_mode} · queue ${env.queue_enabled ? 'on' : 'off'}`
              : 'Loading…'}
          </p>
          <p className="card__hint">Chains: {env?.enabled_chains.join(', ') || '—'}</p>
          <p className="card__hint">Primary: {env?.primary_chain || '—'}</p>
          <p className="card__hint">Providers: {env?.enabled_providers.join(', ') || 'none'}</p>
          <button
            className="btn"
            type="button"
            onClick={() => {
              clearAdminKey();
              window.location.reload();
            }}
          >
            Clear admin key from this tab
          </button>
        </Card>
        <Card title="Privy checklist" hint="Rheza cannot read Dashboard-owned controls over an API.">
          <p className="card__hint">
            Enabled: {checklist?.privy_enabled ? 'yes' : 'no'} · verification key:{' '}
            {checklist?.verification_key_configured ? 'set' : 'missing'} · webhook secret:{' '}
            {checklist?.webhook_secret_configured ? 'set' : 'missing'} · authorization key:{' '}
            {checklist?.authorization_key_configured ? 'set' : 'not set'}
          </p>
          <ul>
            {(checklist?.notes ?? []).map((note) => (
              <li key={note}>{note}</li>
            ))}
          </ul>
        </Card>
      </div>
      <Card title="Provider circuits" hint="A Honeycoin outage must not open Avenia's breaker.">
        <Table
          headers={['Provider', 'State', 'Failures', 'Retry after']}
          rows={(data?.circuits ?? []).map((row) => [
            row.provider,
            <Badge key={`${row.provider}-s`} status={row.state} />,
            String(row.failures),
            row.retryAfterMs ? `${Math.ceil(row.retryAfterMs / 1000)}s` : '—',
          ])}
        />
      </Card>
    </main>
  );
}
