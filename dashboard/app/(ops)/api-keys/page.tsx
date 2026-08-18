import { Topbar } from '@/components/Topbar';
import { Card } from '@/components/ui/Card';
import { PreviewNote } from '@/components/ui/PreviewNote';
import { Table } from '@/components/ui/Table';
import { MOCK_API_KEYS } from '@/lib/mockData';

export default function ApiKeysPage() {
  return (
    <main className="main">
      <Topbar
        title="API Keys"
        subtitle="Server credentials for /v1/server sessions and webhook registration."
      />
      <PreviewNote />
      <Card title="Keys">
        <div className="toolbar">
          <p className="card__hint" style={{ margin: 0 }}>
            Secrets are shown masked. Rotate keys from this page once wiring is live.
          </p>
          <button className="btn btn--primary" type="button" disabled>
            Create key
          </button>
        </div>
        <Table
          headers={['Label', 'Key', 'Created', 'Last used']}
          rows={MOCK_API_KEYS.map((row) => [
            row.label,
            <span key={row.masked} className="masked-key">
              {row.masked}
            </span>,
            row.created,
            row.lastUsed,
          ])}
        />
      </Card>
    </main>
  );
}
