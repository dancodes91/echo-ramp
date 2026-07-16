'use client';

import { useState } from 'react';

import {
  actionEnabled,
  nextStepHint,
  SIM_ACTION_LABELS,
  SIM_ACTIONS_BY_DIRECTION,
} from '@/lib/consoleLogic';
import type { DebugSnapshot, SessionDirection, SimAction } from '@/lib/types';
import { Card } from '@/components/ui/Card';

export function SimulationControls({
  direction,
  debug,
  lastPayload,
  lastBroadcastHash,
  lastBroadcastTransferId,
  sessionId,
  clientToken,
  busyAction,
  onSimulate,
}: {
  direction: SessionDirection;
  debug: DebugSnapshot | null;
  lastPayload: unknown;
  lastBroadcastHash: string | null;
  lastBroadcastTransferId: string | null;
  sessionId: string | null;
  clientToken: string | null;
  busyAction: SimAction | null;
  onSimulate: (action: SimAction) => void;
}) {
  const [tab, setTab] = useState<'payload' | 'session'>('payload');
  const corridor = debug?.session?.direction ?? direction;
  const actions = SIM_ACTIONS_BY_DIRECTION[corridor] ?? [];
  const hint = nextStepHint(debug, { lastBroadcastHash, lastBroadcastTransferId });

  const paneText =
    tab === 'session'
      ? JSON.stringify(
          {
            session_id: sessionId,
            client_token: clientToken ? `${clientToken.slice(0, 24)}…` : null,
            direction: corridor,
          },
          null,
          2,
        )
      : lastPayload
        ? JSON.stringify(lastPayload, null, 2)
        : 'Create a session to begin.';

  return (
    <Card
      title="Simulation controls"
      hint="Buttons fire the same webhook payloads previously typed by hand. Payload JSON is shown after each click."
    >
      <div className="btn-stack">
        {actions.map((action) => {
          const enabled = actionEnabled(action, debug) && !busyAction;
          return (
            <button
              key={action}
              className="btn btn--secondary"
              type="button"
              disabled={!enabled}
              onClick={() => onSimulate(action)}
            >
              {busyAction === action ? 'Working…' : SIM_ACTION_LABELS[action]}
            </button>
          );
        })}
      </div>
      <p className="card__hint" style={{ marginTop: 10 }}>
        {hint}
      </p>
      <div style={{ marginTop: 14 }}>
        <div className="tabs">
          <button
            className={`tab${tab === 'payload' ? ' tab--active' : ''}`}
            type="button"
            onClick={() => setTab('payload')}
          >
            Last payload
          </button>
          <button
            className={`tab${tab === 'session' ? ' tab--active' : ''}`}
            type="button"
            onClick={() => setTab('session')}
          >
            Session ids
          </button>
        </div>
        <pre className="code">{paneText}</pre>
      </div>
    </Card>
  );
}
