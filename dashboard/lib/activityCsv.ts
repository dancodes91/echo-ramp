import type { PlatformActivityItem } from './platformApi';

function csvCell(value: string | null | undefined): string {
  const text = value ?? '';
  if (/[",\n]/.test(text)) {
    return `"${text.replaceAll('"', '""')}"`;
  }
  return text;
}

export function activityToCsv(items: readonly PlatformActivityItem[]): string {
  const header = [
    'when',
    'title',
    'kind',
    'direction',
    'amount',
    'asset',
    'status',
    'reference',
    'explorer_url',
  ];
  const rows = items.map((item) => [
    item.created_at,
    item.title,
    item.kind,
    item.direction,
    item.amount ?? '',
    item.asset ?? '',
    item.status,
    item.reference ?? '',
    item.explorer_url ?? '',
  ]);
  return [header, ...rows].map((row) => row.map(csvCell).join(',')).join('\n');
}

export function downloadActivityCsv(items: readonly PlatformActivityItem[], filename: string): void {
  const blob = new Blob([activityToCsv(items)], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}
