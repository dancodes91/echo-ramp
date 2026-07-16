import type { ReactNode } from 'react';

export function Card({
  title,
  hint,
  children,
  className = '',
}: {
  title?: string;
  hint?: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={`card ${className}`.trim()}>
      {title ? <h2>{title}</h2> : null}
      {hint ? <p className="card__hint">{hint}</p> : null}
      {children}
    </section>
  );
}
