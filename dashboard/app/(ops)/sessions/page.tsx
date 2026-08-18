import { Topbar } from '@/components/Topbar';
import { Badge } from '@/components/ui/Badge';
import { Card } from '@/components/ui/Card';
import { PreviewNote } from '@/components/ui/PreviewNote';
import { Table } from '@/components/ui/Table';
import { MOCK_SESSIONS } from '@/lib/mockData';
import { short } from '@/lib/format';

export default function SessionsPage() {
  return (
    <main className="main">
      <Topbar
        title="Sessions"
        subtitle="Browse ramp sessions across off-ramp, on-ramp, and wallet-to-wallet."
      />
      <PreviewNote />
      <Card title="All sessions">
        <div className="toolbar">
          <div className="toolbar__filters">
            <select defaultValue="all" disabled>
              <option value="all">All corridors</option>
              <option value="off_ramp">Off-ramp</option>
              <option value="on_ramp">On-ramp</option>
              <option value="wallet_to_wallet">W2W</option>
            </select>
            <select defaultValue="all" disabled>
              <option value="all">All states</option>
              <option value="completed">Completed</option>
              <option value="pending">Pending</option>
              <option value="failed">Failed</option>
            </select>
            <input type="search" placeholder="Search session id…" disabled />
          </div>
        </div>
        <Table
          headers={['Session', 'Direction', 'Amount', 'State', 'Created']}
          rows={MOCK_SESSIONS.map((row) => [
            <span key={`${row.id}-id`} className="masked-key" title={row.id}>
              {short(row.id, 22)}
            </span>,
            row.direction.replace(/_/g, ' '),
            row.amount,
            <Badge key={`${row.id}-state`} status={row.state} />,
            row.created,
          ])}
        />
      </Card>
    </main>
  );
}
