'use client';

import { ActivityFeed } from './ActivityFeed';
import { Badge } from '@/components/ui/Badge';
import { KeyValue } from '@/components/ui/KeyValue';
import { fmtAmount, short } from '@/lib/format';
import type { DebugSnapshot, SdkEventEntry } from '@/lib/types';

export function InfoRail({
  debug,
  sdkEvents,
}: {
  debug: DebugSnapshot | null;
  sdkEvents: SdkEventEntry[];
}) {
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

  return (
    <section className="card info-panel">
      <div>
        <h2>Info flow</h2>
        <p className="card__hint" style={{ marginTop: 6 }}>
          Live poll of <code>/v1/dev/sessions/:id/debug</code> plus SDK events.
        </p>
      </div>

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
            ['Named account', named?.account_identifier ? short(named.account_identifier, 22) : '—'],
            [
              'Deposit addr',
              order?.programme_deposit_address ? short(order.programme_deposit_address, 22) : '—',
            ],
            ['Provider order', order?.provider_order_id ? short(order.provider_order_id, 22) : '—'],
            ['Tx hash', order?.tx_hash ? short(order.tx_hash, 22) : '—'],
            [
              'Payment intent',
              pay?.payment_intent_id ? short(pay.payment_intent_id, 22) : '—',
            ],
            ['KYC', debug?.kyc?.status ? <Badge key="kyc" status={debug.kyc.status} /> : '—'],
          ]}
        />
      </div>

      <div>
        <h3 style={{ margin: '0 0 10px', fontSize: '0.9rem' }}>Activity feed</h3>
        <ActivityFeed debug={debug} sdkEvents={sdkEvents} />
      </div>
    </section>
  );
}
