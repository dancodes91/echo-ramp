export type BadgeTone = 'success' | 'pending' | 'error' | 'neutral';

export function badgeTone(status: string | null | undefined): BadgeTone {
  const s = String(status || '').toLowerCase();
  if (/complete|approved|active|cleared|filled|settled|success/.test(s)) return 'success';
  if (/fail|reject|error|cancel/.test(s)) return 'error';
  if (/pending|required|review|initiated/.test(s)) return 'pending';
  return 'neutral';
}

export function prettyStatus(status: string | null | undefined): string {
  return String(status ?? '—').replace(/_/g, ' ');
}
