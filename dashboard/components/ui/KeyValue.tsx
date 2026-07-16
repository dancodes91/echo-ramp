import type { ReactNode } from 'react';

export function KeyValue({ rows }: { rows: Array<[string, ReactNode]> }) {
  return (
    <div className="kv">
      {rows.map(([label, value]) => (
        <div className="kv__row" key={label}>
          <span>{label}</span>
          <span>{value ?? '—'}</span>
        </div>
      ))}
    </div>
  );
}
