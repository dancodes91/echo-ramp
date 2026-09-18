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
  created_at: string;
}

export default function ApiKeysPage() {
  const [items, setItems] = useState<IntegratorRow[]>([]);
  const [note, setNote] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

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

  return (
    <main className="main">
      <Topbar
        title="API Keys"
        subtitle="Integrator accounts. Secrets are never shown in this UI."
      />
      {error ? <p className="card__hint">{error}</p> : null}
      <Card title="Integrators" hint={note ?? undefined}>
        <Table
          headers={['Name', 'Status', 'Created']}
          rows={items.map((row) => [
            row.name,
            <Badge key={`${row.id}-s`} status={row.status} />,
            new Date(row.created_at).toLocaleString(),
          ])}
        />
      </Card>
    </main>
  );
}
