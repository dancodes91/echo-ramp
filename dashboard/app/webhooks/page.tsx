import { Topbar } from '@/components/Topbar';
import { Badge } from '@/components/ui/Badge';
import { Card } from '@/components/ui/Card';
import { PreviewNote } from '@/components/ui/PreviewNote';
import { Table } from '@/components/ui/Table';
import { MOCK_WEBHOOK_DELIVERIES, MOCK_WEBHOOK_ENDPOINTS } from '@/lib/mockData';

export default function WebhooksPage() {
  return (
    <main className="main">
      <Topbar
        title="Webhooks"
        subtitle="Manage outbound webhook endpoints and review recent deliveries."
      />
      <PreviewNote />
      <Card title="Endpoints">
        <div className="toolbar">
          <p className="card__hint" style={{ margin: 0 }}>
            Signed deliveries to your HTTPS receivers.
          </p>
          <button className="btn btn--primary" type="button" disabled>
            Add endpoint
          </button>
        </div>
        <Table
          headers={['URL', 'Status', 'Events', 'Created']}
          rows={MOCK_WEBHOOK_ENDPOINTS.map((row) => [
            <span key={row.url} className="masked-key">
              {row.url}
            </span>,
            <Badge key={`${row.url}-s`} status={row.status} />,
            row.events,
            row.created,
          ])}
        />
      </Card>
      <Card title="Recent deliveries">
        <Table
          headers={['Event', 'HTTP', 'Latency', 'Delivered']}
          rows={MOCK_WEBHOOK_DELIVERIES.map((row, i) => [
            row.event.replace(/_/g, ' '),
            <Badge
              key={`${i}-st`}
              status={row.status >= 200 && row.status < 300 ? 'success' : 'failed'}
            />,
            row.latency,
            row.at,
          ])}
        />
      </Card>
    </main>
  );
}
