import { Topbar } from '@/components/Topbar';
import { Badge } from '@/components/ui/Badge';
import { Card } from '@/components/ui/Card';
import { PreviewNote } from '@/components/ui/PreviewNote';
import { StatCard } from '@/components/ui/StatCard';
import { Table } from '@/components/ui/Table';
import { MOCK_RECENT_ACTIVITY, MOCK_STATS } from '@/lib/mockData';

export default function OverviewPage() {
  return (
    <main className="main">
      <Topbar
        title="Overview"
        subtitle="Programme volume, session health, and recent integrator activity."
      />
      <PreviewNote />
      <div className="stat-grid">
        {MOCK_STATS.map((stat) => (
          <StatCard key={stat.label} {...stat} />
        ))}
      </div>
      <Card title="Recent activity" hint="Illustrative feed of outbound integrator events.">
        <Table
          headers={['Event', 'Session', 'Corridor', 'When']}
          rows={MOCK_RECENT_ACTIVITY.map((row) => [
            <Badge key={`${row.id}-e`} status={row.event} />,
            <span key={`${row.id}-s`} className="masked-key">
              {row.session}
            </span>,
            row.corridor.replace(/_/g, ' '),
            new Date(row.at).toLocaleString(),
          ])}
        />
      </Card>
    </main>
  );
}
