'use client';

import { useCallback, useEffect, useState } from 'react';

import { Topbar } from '@/components/Topbar';
import { Badge } from '@/components/ui/Badge';
import { Card } from '@/components/ui/Card';
import { Table } from '@/components/ui/Table';
import { AdminApiError, adminFetch } from '@/lib/adminApi';
import { short } from '@/lib/format';

interface WebhookRow {
  id: string;
  source: string;
  signature_verified: boolean;
  external_event_id: string | null;
  processed_at: string | null;
  created_at: string;
}

export default function WebhooksPage() {
  const [items, setItems] = useState<WebhookRow[]>([]);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      const payload = await adminFetch<{ items: WebhookRow[] }>('/v1/admin/webhooks?limit=80');
      setItems(payload.items);
    } catch (err) {
      setError(err instanceof AdminApiError ? err.message : 'Failed to load webhooks');
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <main className="main">
      <Topbar
        title="Webhooks"
        subtitle="Inbound webhook inbox. Full KYC and payment payloads are not returned."
      />
      {error ? <p className="card__hint">{error}</p> : null}
      <Card
        title="Inbox"
        hint="Outbound integrator endpoints are provisioned on the server. This page does not create receivers."
      >
        <Table
          headers={['Source', 'Event id', 'Verified', 'Processed', 'Received']}
          rows={items.map((row) => [
            row.source,
            <span key={row.id} className="masked-key" title={row.external_event_id ?? row.id}>
              {short(row.external_event_id ?? row.id, 28)}
            </span>,
            <Badge key={`${row.id}-v`} status={row.signature_verified ? 'verified' : 'unverified'} />,
            row.processed_at ? new Date(row.processed_at).toLocaleString() : 'pending',
            new Date(row.created_at).toLocaleString(),
          ])}
        />
      </Card>
    </main>
  );
}
