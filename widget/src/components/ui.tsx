import type { ReactNode } from 'react';

export function Card({ title, children }: { title?: string; children: ReactNode }) {
  return (
    <div className="echo-card">
      {title ? <h2 className="echo-card__title">{title}</h2> : null}
      {children}
    </div>
  );
}

export function Panel({ title, children }: { title?: string; children: ReactNode }) {
  return (
    <div className="echo-panel">
      {title ? <h3 className="echo-panel__title">{title}</h3> : null}
      {children}
    </div>
  );
}

export function ConfirmDialog({
  open,
  title = 'Review this payment',
  description = 'Check the amount, rail, and destination before you continue.',
  rows,
  confirmLabel = 'Confirm',
  busy,
  onClose,
  onConfirm,
}: {
  open: boolean;
  title?: string;
  description?: string;
  rows: Array<{ label: string; value: string }>;
  confirmLabel?: string;
  busy?: boolean;
  onClose: () => void;
  onConfirm: () => void;
}) {
  if (!open) {
    return null;
  }
  return (
    <div className="echo-modal" role="dialog" aria-modal="true" aria-labelledby="echo-confirm-title">
      <div className="echo-modal__card">
        <h3 id="echo-confirm-title">{title}</h3>
        <p>{description}</p>
        <KeyValueList rows={rows} />
        <div className="echo-btn-stack">
          <Button onClick={onConfirm} disabled={busy}>
            {confirmLabel}
          </Button>
          <Button variant="secondary" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
        </div>
      </div>
    </div>
  );
}

export function Alert({ variant, children }: { variant: 'info' | 'error' | 'success'; children: ReactNode }) {
  return <div className={`echo-alert echo-alert--${variant}`}>{children}</div>;
}

export function Button({
  children,
  onClick,
  disabled,
  variant = 'primary',
}: {
  children: ReactNode;
  onClick?: () => void;
  disabled?: boolean;
  variant?: 'primary' | 'secondary' | 'icon';
}) {
  return (
    <button type="button" className={`echo-btn echo-btn--${variant}`} onClick={onClick} disabled={disabled}>
      {children}
    </button>
  );
}

export function Field({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <label className="echo-field">
      <span className="echo-field__label">{label}</span>
      {children}
    </label>
  );
}

export function TextInput(props: React.InputHTMLAttributes<HTMLInputElement>) {
  return <input className="echo-input" {...props} />;
}

export function Select(props: React.SelectHTMLAttributes<HTMLSelectElement>) {
  return <select className="echo-select" {...props} />;
}

export function StatusBadge({
  status,
  label,
}: {
  status: 'success' | 'pending' | 'error' | 'neutral' | string;
  /** Optional display text when `status` is only used for colour. */
  label?: string;
}) {
  const normalised = status.toLowerCase();
  const variant =
    normalised.includes('complete') ||
    normalised.includes('approved') ||
    normalised.includes('active') ||
    normalised.includes('cleared') ||
    normalised.includes('filled') ||
    normalised.includes('settled') ||
    normalised.includes('connected') ||
    normalised === 'success'
      ? 'success'
      : normalised.includes('fail') ||
          normalised.includes('reject') ||
          normalised.includes('error') ||
          normalised.includes('cancel')
        ? 'error'
        : normalised.includes('pending') ||
            normalised.includes('required') ||
            normalised.includes('review') ||
            normalised.includes('creating') ||
            normalised.includes('connecting') ||
            normalised.includes('signing') ||
            normalised === 'pending'
          ? 'pending'
          : 'neutral';

  return (
    <span className={`echo-badge echo-badge--${variant}`}>
      {(label ?? status).replace(/_/g, ' ')}
    </span>
  );
}

export function KeyValueList({
  rows,
}: {
  rows: Array<{ label: string; value: ReactNode }>;
}) {
  return (
    <dl className="echo-kv">
      {rows.map((row) => (
        <div className="echo-kv__row" key={row.label}>
          <dt className="echo-kv__label">{row.label}</dt>
          <dd className="echo-kv__value">{row.value}</dd>
        </div>
      ))}
    </dl>
  );
}

export interface StepperItem {
  id: string;
  label: string;
}

export function Stepper({
  steps,
  currentId,
}: {
  steps: StepperItem[];
  currentId: string;
}) {
  const currentIndex = Math.max(
    0,
    steps.findIndex((step) => step.id === currentId),
  );
  // When the flow has reached the final step, every step is done.
  const allDone = currentId === 'completed' && currentIndex === steps.length - 1;

  return (
    <ol className="echo-stepper" aria-label="Progress">
      {steps.map((step, index) => {
        const state =
          allDone || index < currentIndex ? 'done' : index === currentIndex ? 'current' : 'upcoming';
        return (
          <li key={step.id} className={`echo-stepper__item echo-stepper__item--${state}`}>
            <span className="echo-stepper__dot">{state === 'done' ? '✓' : index + 1}</span>
            <span className="echo-stepper__label">{step.label}</span>
          </li>
        );
      })}
    </ol>
  );
}

export function ProgressBar({ value }: { value: number }) {
  const clamped = Math.max(0, Math.min(100, value));
  return (
    <div className="echo-progress" role="progressbar" aria-valuenow={clamped} aria-valuemin={0} aria-valuemax={100}>
      <div className="echo-progress__bar" style={{ width: `${clamped}%` }} />
    </div>
  );
}

/** Echo-owned attribution — not a Palisade SDK flag (hosted popup still open with Ripple). */
export function PoweredByRipple({ compact = false }: { compact?: boolean }) {
  return (
    <p className={compact ? 'echo-powered echo-powered--compact' : 'echo-powered'}>
      Powered by Ripple
    </p>
  );
}
