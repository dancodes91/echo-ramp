'use client';

import { Card } from '@/components/ui/Card';

export function WidgetStage({ hasSession }: { hasSession: boolean }) {
  return (
    <Card
      className="widget-stage"
      title="Embedded widget"
      hint="Mounted via EchoRamp.mount. Default sessions are USDC rails; Palisade is opt-in."
    >
      <div className="widget-frame">
        {/* The SDK owns #echo-ramp and rewrites its DOM (innerHTML/iframe), so
            React must never render children inside it — the empty state lives
            as a sibling instead. */}
        {!hasSession ? (
          <div className="widget-empty">Create a session to mount the widget here.</div>
        ) : null}
        <div id="echo-ramp" />
      </div>
    </Card>
  );
}
