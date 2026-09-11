'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';

import { Topbar } from '@/components/Topbar';
import { Badge } from '@/components/ui/Badge';
import { Card } from '@/components/ui/Card';
import { Table } from '@/components/ui/Table';
import { AdminApiError, adminFetch } from '@/lib/adminApi';
import { short } from '@/lib/format';

interface SessionRow {
  id: string;
  direction: string;
  state: string;
  account_id: string;
  created_at: string;
}

interface RailOrderRow {
  id: string;
  provider: string;
  direction: string;
  status: string;
  fiat_amount: string;
  fiat_currency: string;
  created_at: string;
}

export default function SessionsPage() {
  const [sessions, setSessions] = useState<SessionRow[]>([]);
  const [orders, setOrders] = useState<RailOrderRow[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState('all');
  const [providerFilter, setProviderFilter] = useState('all');

  const load = useCallback(async () => {
    setError(null);
    try {
      const query = new URLSearchParams({ limit: '80' });
      if (providerFilter !== 'all') {
        query.set('provider', providerFilter);
      }
      if (statusFilter !== 'all') {
        query.set('status', statusFilter);
      }
      const [sessionPayload, orderPayload] = await Promise.all([
        adminFetch<{ items: SessionRow[] }>('/v1/admin/sessions?limit=50'),
        adminFetch<{ items: RailOrderRow[] }>(`/v1/admin/rail-orders?${query.toString()}`),
      ]);
      setSessions(sessionPayload.items);
      setOrders(orderPayload.items);
    } catch (err) {
      setError(err instanceof AdminApiError ? err.message : 'Failed to load sessions');
    }
  }, [providerFilter, statusFilter]);

  useEffect(() => {
    void load();
  }, [load]);

  const providers = useMemo(
    () => Array.from(new Set(orders.map((order) => order.provider))).sort(),
    [orders],
  );

  async function refreshOrder(id: string) {
    setBusyId(id);
    setError(null);
    try {
      await adminFetch(`/v1/admin/rail-orders/${id}/refresh`, { method: 'POST' });
      await load();
    } catch (err) {
      setError(err instanceof AdminApiError ? err.message : 'Refresh failed');
    } finally {
      setBusyId(null);
    }
  }

  return (
    <main className="main">
      <Topbar
        title="Sessions"
        subtitle="Ramp sessions (ids and status only) and open corridor rail orders. Refresh is GET-only."
      />
      {error ? <p className="card__hint">{error}</p> : null}
      <Card title="Rail orders">
        <div className="toolbar">
          <div className="toolbar__filters">
            <select value={providerFilter} onChange={(event) => setProviderFilter(event.target.value)}>
              <option value="all">All providers</option>
              {providers.map((provider) => (
                <option key={provider} value={provider}>
                  {provider}
                </option>
              ))}
            </select>
            <select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)}>
              <option value="all">All states</option>
              <option value="created">created</option>
              <option value="pending">pending</option>
              <option value="submitted">submitted</option>
              <option value="partially_confirmed">partially_confirmed</option>
              <option value="confirmed">confirmed</option>
              <option value="failed">failed</option>
            </select>
          </div>
        </div>
        <Table
          headers={['Order', 'Provider', 'Direction', 'Amount', 'State', '']}
          rows={orders.map((row) => [
            <span key={`${row.id}-id`} className="masked-key" title={row.id}>
              {short(row.id, 22)}
            </span>,
            row.provider,
            row.direction.replace(/_/g, ' '),
            `${row.fiat_amount} ${row.fiat_currency}`,
            <Badge key={`${row.id}-state`} status={row.status} />,
            <button
              key={`${row.id}-r`}
              className="btn"
              type="button"
              disabled={busyId === row.id}
              onClick={() => void refreshOrder(row.id)}
            >
              {busyId === row.id ? 'Refreshing…' : 'Refresh'}
            </button>,
          ])}
        />
      </Card>
      <Card title="Ramp sessions" hint="No session tokens are returned.">
        <Table
          headers={['Session', 'Direction', 'State', 'Created']}
          rows={sessions.map((row) => [
            <span key={`${row.id}-id`} className="masked-key" title={row.id}>
              {short(row.id, 22)}
            </span>,
            row.direction.replace(/_/g, ' '),
            <Badge key={`${row.id}-state`} status={row.state} />,
            new Date(row.created_at).toLocaleString(),
          ])}
        />
      </Card>
    </main>
  );
}
