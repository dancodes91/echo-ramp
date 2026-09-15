'use client';

import { useMemo, useState } from 'react';

import { ActivityFeed } from './ActivityFeed';
import { Badge } from '@/components/ui/Badge';
import { KeyValue } from '@/components/ui/KeyValue';
import { fmtAmount, short } from '@/lib/format';
import type { DebugSnapshot, SdkEventEntry } from '@/lib/types';

type RailTab = 'overview' | 'ledger' | 'audit' | 'webhooks';

export function InfoRail({
  debug,
  sdkEvents,
}: {
  debug: DebugSnapshot | null;
  sdkEvents: SdkEventEntry[];
}) {
  const [tab, setTab] = useState<RailTab>('overview');
  const session = debug?.session;
  const order = debug?.order;
  const named = debug?.named_account;
  const pay = debug?.payment_authorisation;

  const stateChanges = (debug?.ledger_events || [])
    .filter((e) => e.event_type === 'state_change')
    .map((e) => ({
      to: (e.metadata?.to ?? e.metadata?.state) as string | undefined,
      from: e.metadata?.from as string | undefined,
    }));

  const ledgerRows = useMemo(
    () =>
      (debug?.ledger_events || [])
        .slice()
        .reverse()
        .slice(0, 24),
    [debug?.ledger_events],
  );

  const auditRows = useMemo(
    () => (debug?.audit_logs || []).slice(0, 24),
    [debug?.audit_logs],
  );

  const inbound = debug?.inbound_webhooks || [];
  const outbound = debug?.outbound_webhooks || [];

  const tabs: Array<{ id: RailTab; label: string; count?: number }> = [
    { id: 'overview', label: 'Overview' },
    { id: 'ledger', label: 'Ledger', count: ledgerRows.length },
    { id: 'audit', label: 'Audit', count: auditRows.length },
    {
      id: 'webhooks',
      label: 'Webhooks',
      count: inbound.length + outbound.length,
    },
  ];

  return (
    <section className="card info-panel">
      <div>
        <h2>Session evidence</h2>
        <p className="card__hint" style={{ marginTop: 6 }}>
          Live <code>/v1/dev/sessions/:id/debug</code> — ledger, audit, and webhook delivery for
          the stub demo.
        </p>
      </div>

      <div className="tabs">
        {tabs.map((t) => (
          <button
            key={t.id}
            className={`tab${tab === t.id ? ' tab--active' : ''}`}
            type="button"
            onClick={() => setTab(t.id)}
          >
            {t.label}
            {typeof t.count === 'number' ? ` (${t.count})` : ''}
          </button>
        ))}
      </div>

      {tab === 'overview' && (
        <>
          <div className="entity">
            <h3>Session</h3>
            {session ? (
              <KeyValue
                rows={[
                  ['State', <Badge key="state" status={session.state} />],
                  ['Direction', session.direction.replace(/_/g, ' ')],
                  ['Actions', (session.required_actions || []).join(', ') || '—'],
                  [
                    'Amount',
                    session.amount
                      ? `${fmtAmount(session.amount, { fiat: true })} ${session.currency}`
                      : '—',
                  ],
                  ['Session', short(session.id, 22)],
                ]}
              />
            ) : (
              <KeyValue rows={[['State', '—']]} />
            )}
          </div>

          <div className="entity">
            <h3>State timeline</h3>
            <ul className="timeline">
              {!session ? (
                <li>
                  <span className="timeline__dot" />
                  <span>Waiting for session…</span>
                </li>
              ) : stateChanges.length === 0 ? (
                <li>
                  <span className="timeline__dot" />
                  <span>{session.state}</span>
                </li>
              ) : (
                stateChanges.map((e, i) => (
                  <li key={i}>
                    <span className="timeline__dot" />
                    <span>
                      {e.from ?? '·'} → <strong>{e.to}</strong>
                    </span>
                  </li>
                ))
              )}
            </ul>
          </div>

          <div className="entity">
            <h3>Key entities</h3>
            <KeyValue
              rows={[
                [
                  'Named account',
                  named?.account_identifier ? short(named.account_identifier, 22) : '—',
                ],
                [
                  'Deposit addr',
                  order?.programme_deposit_address
                    ? short(order.programme_deposit_address, 22)
                    : '—',
                ],
                [
                  'Provider order',
                  order?.provider_order_id ? short(order.provider_order_id, 22) : '—',
                ],
                ['Tx hash', order?.tx_hash ? short(order.tx_hash, 22) : '—'],
                [
                  'Payment intent',
                  pay?.payment_intent_id ? short(pay.payment_intent_id, 22) : '—',
                ],
                ['KYC', debug?.kyc?.status ? <Badge key="kyc" status={debug.kyc.status} /> : '—'],
                [
                  'Transfer',
                  debug?.transfer
                    ? `${debug.transfer.status}${debug.transfer.tx_hash ? ` · ${short(debug.transfer.tx_hash, 12)}` : ''}`
                    : '—',
                ],
              ]}
            />
          </div>

          <div>
            <h3 style={{ margin: '0 0 10px', fontSize: '0.9rem' }}>Activity feed</h3>
            <ActivityFeed debug={debug} sdkEvents={sdkEvents} />
          </div>
        </>
      )}

      {tab === 'ledger' && (
        <div className="evidence-list">
          {ledgerRows.length === 0 ? (
            <p className="card__hint">No ledger events yet.</p>
          ) : (
            ledgerRows.map((e) => (
              <article className="evidence-row" key={e.id}>
                <div className="evidence-row__head">
                  <strong>{e.event_type.replace(/_/g, ' ')}</strong>
                  {e.status ? <Badge status={e.status} /> : null}
                </div>
                <div className="evidence-row__meta">
                  {fmtAmount(e.amount)} {e.asset}
                  {e.direction ? ` · ${e.direction}` : ''}
                  {e.tx_hash ? ` · ${short(e.tx_hash, 16)}` : ''}
                </div>
                <div className="evidence-row__meta">
                  {new Date(e.created_at).toLocaleTimeString()}
                </div>
              </article>
            ))
          )}
        </div>
      )}

      {tab === 'audit' && (
        <div className="evidence-list">
          {auditRows.length === 0 ? (
            <p className="card__hint">No audit rows for this session yet.</p>
          ) : (
            auditRows.map((a) => (
              <article className="evidence-row" key={a.id}>
                <div className="evidence-row__head">
                  <strong>{a.action}</strong>
                  <span className="evidence-row__pill">{a.actor_type}</span>
                </div>
                <div className="evidence-row__meta">
                  {a.resource_type}
                  {a.resource_id ? ` · ${short(a.resource_id, 18)}` : ''}
                </div>
                <div className="evidence-row__meta">
                  {new Date(a.created_at).toLocaleTimeString()}
                </div>
              </article>
            ))
          )}
        </div>
      )}

      {tab === 'webhooks' && (
        <div className="evidence-list">
          <h3 className="evidence-subhead">Inbound (partner → Rheza)</h3>
          {inbound.length === 0 ? (
            <p className="card__hint">No inbound webhooks yet — use Simulate controls.</p>
          ) : (
            inbound.slice(0, 12).map((w) => (
              <article className="evidence-row" key={w.id}>
                <div className="evidence-row__head">
                  <strong>{w.source}</strong>
                  <Badge status={w.processed_at ? 'completed' : 'pending'} />
                </div>
                <div className="evidence-row__meta">
                  {w.external_event_id || short(w.id, 16)}
                  {w.signature_verified ? ' · verified' : ' · unsigned/stub'}
                </div>
                <div className="evidence-row__meta">
                  {new Date(w.created_at).toLocaleTimeString()}
                </div>
              </article>
            ))
          )}

          <h3 className="evidence-subhead">Outbound (Rheza → integrator)</h3>
          {outbound.length === 0 ? (
            <p className="card__hint">No outbound deliveries for this session yet.</p>
          ) : (
            outbound.slice(0, 12).map((d) => (
              <article className="evidence-row" key={d.id}>
                <div className="evidence-row__head">
                  <strong>{d.event_type}</strong>
                  <Badge status={d.status} />
                </div>
                <div className="evidence-row__meta">
                  attempts {d.attempts}
                  {d.response_code != null ? ` · HTTP ${d.response_code}` : ''}
                  {d.last_error ? ` · ${d.last_error.slice(0, 80)}` : ''}
                </div>
                <div className="evidence-row__meta">
                  {new Date(d.created_at).toLocaleTimeString()}
                </div>
              </article>
            ))
          )}
        </div>
      )}
    </section>
  );
}
