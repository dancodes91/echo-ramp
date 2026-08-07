'use client';

import { Badge } from '@/components/ui/Badge';
import { fmtAmount, short } from '@/lib/format';
import type { DebugSnapshot, SdkEventEntry } from '@/lib/types';

export function ActivityFeed({
  debug,
  sdkEvents,
}: {
  debug: DebugSnapshot | null;
  sdkEvents: SdkEventEntry[];
}) {
  const webhookCards = (debug?.inbound_webhooks || []).map((w) => ({
    at: w.created_at,
    source: w.source,
    title: `${w.source} webhook`,
    status: w.processed_at ? 'completed' : 'pending',
    body: w.external_event_id || JSON.stringify(w.payload).slice(0, 120),
  }));

  const outboundCards = (debug?.outbound_webhooks || []).map((d) => ({
    at: d.created_at,
    source: 'outbound',
    title: d.event_type.replace(/_/g, ' '),
    status: d.status,
    body: `attempts ${d.attempts}${d.response_code != null ? ` · HTTP ${d.response_code}` : ''}`,
  }));

  const auditCards = (debug?.audit_logs || []).slice(0, 8).map((a) => ({
    at: a.created_at,
    source: 'audit',
    title: a.action,
    status: 'completed',
    body: `${a.resource_type}${a.resource_id ? ` · ${short(a.resource_id, 14)}` : ''}`,
  }));

  const ledgerCards = (debug?.ledger_events || [])
    .filter((e) => e.event_type !== 'state_change')
    .slice()
    .reverse()
    .slice(0, 12)
    .map((e) => ({
      at: e.created_at,
      source: 'ledger',
      title: e.event_type.replace(/_/g, ' '),
      status: e.status || 'completed',
      body: `${fmtAmount(e.amount)} ${e.asset}${e.reference_id ? ` · ${short(e.reference_id, 16)}` : ''}`,
    }));

  const sdkCards = sdkEvents.map((e) => ({
    at: e.at,
    source: 'sdk',
    title: e.title.replace(/_/g, ' '),
    status: e.title.includes('fail') ? 'failed' : 'event',
    body: String(e.detail?.step || e.detail?.state || e.detail?.sessionId || ''),
  }));

  const cards = [...sdkCards, ...webhookCards, ...outboundCards, ...auditCards, ...ledgerCards]
    .sort((a, b) => String(b.at).localeCompare(String(a.at)))
    .slice(0, 18);

  if (cards.length === 0) {
    return (
      <div className="feed">
        <div className="feed-card">
          <div className="feed-card__title">No activity yet</div>
        </div>
      </div>
    );
  }

  return (
    <div className="feed">
      {cards.map((c, i) => (
        <article className="feed-card" key={`${c.at}-${c.title}-${i}`}>
          <div className="feed-card__head">
            <div className="feed-card__title">{c.title}</div>
            <Badge status={c.status} />
          </div>
          <div className="progress">
            <span style={{ width: c.status === 'pending' ? '45%' : '100%' }} />
          </div>
          <div className="feed-card__meta">
            {c.source} · {new Date(c.at).toLocaleTimeString()}
          </div>
          <div className="feed-card__meta">{c.body || ''}</div>
        </article>
      ))}
    </div>
  );
}
