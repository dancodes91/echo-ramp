'use client';

import { useCallback, useEffect, useState } from 'react';

import { Topbar } from '@/components/Topbar';
import { Badge } from '@/components/ui/Badge';
import { Card } from '@/components/ui/Card';
import { StatCard } from '@/components/ui/StatCard';
import { Table } from '@/components/ui/Table';
import { AdminApiError, adminFetch } from '@/lib/adminApi';
import { short } from '@/lib/format';

interface OverviewResponse {
  open_rail_orders: number;
  recent_webhooks: Array<{
    id: string;
    source: string;
    signature_verified: boolean;
    created_at: string;
  }>;
  recent_audit: Array<{
    id: string;
    action: string;
    resource_type: string;
    created_at: string;
  }>;
  circuits: Array<{ provider: string; state: string; failures: number }>;
  environment: {
    node_env: string;
    adapter_mode: string;
    queue_enabled: boolean;
    enabled_providers: string[];
  };
}

export default function OverviewPage() {
  const [data, setData] = useState<OverviewResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setError(null);
    try {
      setData(await adminFetch<OverviewResponse>('/v1/admin/overview'));
    } catch (err) {
      setError(err instanceof AdminApiError ? err.message : 'Failed to load overview');
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function runReconcile() {
    setBusy(true);
    setError(null);
    try {
      await adminFetch('/v1/admin/reconcile', {
        method: 'POST',
        body: JSON.stringify({ confirm: true }),
      });
      await load();
    } catch (err) {
      setError(err instanceof AdminApiError ? err.message : 'Reconcile failed');
    } finally {
      setBusy(false);
    }
  }

  const env = data?.environment;

  return (
    <main className="main">
      <Topbar
        title="Overview"
        subtitle="Live open rail orders, inbound webhooks, circuit state, and GET-only reconciliation."
      />
      {error ? <p className="card__hint">{error}</p> : null}
      <div className="stat-grid">
        <StatCard
          label="Open rail orders"
          value={data ? String(data.open_rail_orders) : '—'}
          hint="created / pending / submitted / partial"
        />
        <StatCard
          label="Environment"
          value={env ? `${env.node_env} / ${env.adapter_mode}` : '—'}
          hint={env?.queue_enabled ? 'Queue on' : 'Queue off'}
        />
        <StatCard
          label="Enabled providers"
          value={env?.enabled_providers.length ? String(env.enabled_providers.length) : '0'}
          hint={env?.enabled_providers.join(', ') || 'none'}
        />
        <StatCard
          label="Open circuits"
          value={String((data?.circuits ?? []).filter((circuit) => circuit.state === 'open').length)}
          hint="Per provider; one outage does not disable another"
        />
      </div>
      <Card title="Reconciliation" hint="GET-only. Never re-POSTs creates.">
        <button className="btn btn--primary" type="button" onClick={() => void runReconcile()} disabled={busy}>
          {busy ? 'Running…' : 'Run sweep'}
        </button>
      </Card>
      <Card title="Recent audit">
        <Table
          headers={['Action', 'Resource', 'When']}
          rows={(data?.recent_audit ?? []).map((row) => [
            <Badge key={`${row.id}-a`} status={row.action} />,
            row.resource_type,
            new Date(row.created_at).toLocaleString(),
          ])}
        />
      </Card>
      <Card title="Recent inbound webhooks" hint="Payloads are omitted. KYC bodies never leave the API.">
        <Table
          headers={['Source', 'Verified', 'When']}
          rows={(data?.recent_webhooks ?? []).map((row) => [
            <span key={row.id} className="masked-key" title={row.id}>
              {row.source} · {short(row.id, 18)}
            </span>,
            <Badge key={`${row.id}-v`} status={row.signature_verified ? 'verified' : 'unverified'} />,
            new Date(row.created_at).toLocaleString(),
          ])}
        />
      </Card>
    </main>
  );
}
