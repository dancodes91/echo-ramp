import { badgeTone, prettyStatus } from '@/lib/badges';

export function Badge({ status }: { status: string }) {
  return <span className={`badge badge--${badgeTone(status)}`}>{prettyStatus(status)}</span>;
}
