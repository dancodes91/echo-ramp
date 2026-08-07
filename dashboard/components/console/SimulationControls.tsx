'use client';

import { useState } from 'react';

import {
  actionEnabled,
  nextEnabledAction,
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
  const nextAction = nextEnabledAction(corridor, debug);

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
      hint="Enabled buttons fire the same stub webhook payloads a partner would send. Highlighted = do this next."
    >
      <p className="next-hint" role="status">
        {hint}
      </p>
      <div className="btn-stack">
        {actions.map((action, index) => {
          const enabled = actionEnabled(action, debug) && !busyAction;
          const isNext = nextAction === action;
          return (
            <button
              key={action}
              className={`btn ${isNext ? 'btn--primary' : 'btn--secondary'}${isNext ? ' btn--next' : ''}`}
              type="button"
              disabled={!enabled}
              onClick={() => onSimulate(action)}
            >
              <span className="btn__step">{index + 1}</span>
              {busyAction === action ? 'Working…' : SIM_ACTION_LABELS[action]}
              {isNext && enabled ? <span className="btn__next-tag">Next</span> : null}
            </button>
          );
        })}
      </div>
      {!sessionId ? (
        <p className="card__hint" style={{ marginTop: 10 }}>
          Create a session first — then follow the highlighted simulate step.
        </p>
      ) : null}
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
