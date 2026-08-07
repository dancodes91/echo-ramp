'use client';

import type { DemoJourneyStep } from '@/lib/consoleLogic';

export function DemoJourney({ steps }: { steps: DemoJourneyStep[] }) {
  return (
    <ol className="demo-journey" aria-label="Demo journey">
      {steps.map((step) => (
        <li
          key={step.id}
          className={`demo-journey__step demo-journey__step--${step.status}`}
        >
          <span className="demo-journey__label">{step.label}</span>
          <span className="demo-journey__detail">{step.detail}</span>
        </li>
      ))}
    </ol>
  );
}
