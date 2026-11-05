/**
 * Display rules for the trade window. Progress and the primary action still
 * come from tradePathway(). Amounts stay integer cent strings.
 */
import { formatDeadline } from './display';
import {
  formatUsdFromCents,
  remainingCents,
  termsSigned,
  type Milestone,
  type TradeView,
} from './model';

export const WINDOW = {
  canvas: '#100F26',
  card: '#1C1A42',
  raised: '#16153A',
  line: '#3E3D51',
  lineSoft: '#27263B',
  text: '#FFFFFF',
  muted: '#C6C6D0',
  faint: '#9998A6',
  green: '#4FD88C',
  amber: '#E5B259',
  held: '#5D57E0',
  heldText: '#8FA3E8',
} as const;

export type WindowTone = 'released' | 'review' | 'held' | 'unfunded' | 'refunded' | 'disputed';

export type EscrowSegment = {
  id: string;
  title: string;
  amountCents: string;
  tone: WindowTone;
};

const TONE_LABEL: Record<WindowTone, string> = {
  released: 'Released',
  review: 'In review',
  held: 'Held',
  unfunded: 'Not funded',
  refunded: 'Refunded',
  disputed: 'Disputed',
};

export function isNegotiation(view: Pick<TradeView, 'debtorSignedTermsAt' | 'supplierSignedTermsAt'>): boolean {
  return !termsSigned(view);
}

function escrowFunded(view: TradeView): boolean {
  return (
    remainingCents(view) === '0' &&
    view.escrowStatus !== 'lapsed' &&
    view.escrowStatus !== 'agreed' &&
    view.escrowStatus !== 'awaiting_funds'
  );
}

export function milestoneWindowTone(view: TradeView, milestone: Milestone): WindowTone {
  if (!escrowFunded(view)) {
    return 'unfunded';
  }
  if (milestone.taskStatus === 'released') {
    return 'released';
  }
  if (milestone.taskStatus === 'refunded') {
    return 'refunded';
  }
  if (milestone.taskStatus === 'ruled') {
    if (milestone.dispute?.ruling === 'refund') {
      return 'refunded';
    }
    if (milestone.dispute?.ruling === 'release') {
      return 'released';
    }
    return 'held';
  }
  if (milestone.taskStatus === 'disputed') {
    return 'disputed';
  }
  if (milestone.taskStatus === 'window') {
    return 'review';
  }
  return 'held';
}

export function escrowSegments(view: TradeView): EscrowSegment[] {
  return view.milestones.map((milestone) => ({
    id: milestone.id,
    title: milestone.title,
    amountCents: milestone.amountCents,
    tone: milestoneWindowTone(view, milestone),
  }));
}

export function escrowLegend(view: TradeView): { label: string; amountCents: string; tone: WindowTone }[] {
  const totals = new Map<WindowTone, bigint>();
  for (const segment of escrowSegments(view)) {
    totals.set(segment.tone, (totals.get(segment.tone) ?? 0n) + BigInt(segment.amountCents));
  }
  const order: WindowTone[] = ['released', 'review', 'held', 'unfunded', 'refunded', 'disputed'];
  return order
    .filter((tone) => (totals.get(tone) ?? 0n) > 0n)
    .map((tone) => ({
      label: tone === 'released' && !view.settlementConfirmedAt ? 'Accepted' : TONE_LABEL[tone],
      amountCents: (totals.get(tone) ?? 0n).toString(),
      tone,
    }));
}

export function usd(cents: string): string {
  return `USD ${formatUsdFromCents(cents)}`;
}

export function windowStatus(view: TradeView): { label: string; tone: WindowTone } {
  if (view.frozenAt) {
    return { label: 'Frozen', tone: 'disputed' };
  }
  if (!view.debtorSignedTermsAt && !view.supplierSignedTermsAt) {
    return { label: 'Discussion', tone: 'held' };
  }
  if (isNegotiation(view)) {
    return { label: 'Awaiting signatures', tone: 'review' };
  }
  if (view.memberStatus === 'released') {
    return view.settlementConfirmedAt
      ? { label: 'Settled', tone: 'released' }
      : { label: 'Accepted', tone: 'released' };
  }
  if (view.memberStatus === 'closed') {
    return { label: 'Closed', tone: 'released' };
  }
  if (view.memberStatus === 'refunded') {
    return { label: 'Refunded', tone: 'refunded' };
  }
  if (view.memberStatus === 'disputed') {
    return { label: 'Disputed', tone: 'disputed' };
  }
  if (view.memberStatus === 'lapsed') {
    return { label: 'Lapsed', tone: 'unfunded' };
  }
  if (view.escrowStatus === 'awaiting_funds') {
    return { label: 'Awaiting funds', tone: 'review' };
  }
  if (view.escrowStatus === 'funded' || view.memberStatus === 'in_progress') {
    return { label: 'In escrow', tone: 'review' };
  }
  return { label: 'Agreed', tone: 'held' };
}

export function toneColor(tone: WindowTone): { color: string; background: string; border: string; bar: string } {
  if (tone === 'released') {
    return {
      color: WINDOW.green,
      background: 'rgba(79,216,140,0.10)',
      border: 'rgba(79,216,140,0.45)',
      bar: WINDOW.green,
    };
  }
  if (tone === 'review' || tone === 'disputed') {
    return {
      color: WINDOW.amber,
      background: 'rgba(229,178,89,0.10)',
      border: 'rgba(229,178,89,0.45)',
      bar: WINDOW.amber,
    };
  }
  if (tone === 'held') {
    return {
      color: WINDOW.heldText,
      background: 'rgba(93,87,224,0.16)',
      border: 'rgba(143,163,232,0.40)',
      bar: WINDOW.held,
    };
  }
  if (tone === 'refunded') {
    return {
      color: WINDOW.muted,
      background: 'transparent',
      border: WINDOW.line,
      bar: WINDOW.muted,
    };
  }
  return {
    color: WINDOW.faint,
    background: 'transparent',
    border: WINDOW.line,
    bar: 'transparent',
  };
}

/** Whole-percent progress of a review window. Display only; not a money calculation. */
export function reviewWindowPercent(milestone: Milestone, now = Date.now()): number | null {
  if (milestone.taskStatus !== 'window' || !milestone.evidenceAt || !milestone.windowEndsOn) {
    return null;
  }
  const start = Date.parse(milestone.evidenceAt);
  const end = Date.parse(`${milestone.windowEndsOn}T00:00:00Z`);
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) {
    return null;
  }
  const elapsed = Math.min(Math.max(now - start, 0), end - start);
  return Math.round((elapsed / (end - start)) * 100);
}

export function reviewWindowLabel(milestone: Milestone): string | null {
  if (milestone.taskStatus !== 'window' || !milestone.windowEndsOn) {
    return null;
  }
  return milestone.windowPassed
    ? 'The review window has passed.'
    : `Review window closes ${formatDeadline(milestone.windowEndsOn)}.`;
}
