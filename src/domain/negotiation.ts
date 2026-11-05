import { createHash } from 'node:crypto';

import { getAddress } from 'viem';

export const EVIDENCE_KINDS = ['bill_of_lading', 'shipment', 'inspection', 'delivery', 'acceptance'] as const;
export const DISPUTE_WINDOWS = [7, 14] as const;

export type TermsMilestone = {
  position: number;
  title: string;
  usd_cents: string;
  evidence_kind: (typeof EVIDENCE_KINDS)[number];
  dispute_window_days: (typeof DISPUTE_WINDOWS)[number];
};

export type TermsBody = {
  goods: string;
  usd_cents: string;
  reviewer_name: string;
  funding_deadline: string | null;
  performance_deadline: string | null;
  milestones: TermsMilestone[];
};

const CENTS = /^\d{1,60}$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;

export function hashTermsBody(body: TermsBody): string {
  return createHash('sha256').update(canonicalTermsBody(body)).digest('hex');
}

export function canonicalTermsBody(body: TermsBody): string {
  const milestones = [...body.milestones].sort((left, right) => left.position - right.position);
  return JSON.stringify({
    funding_deadline: body.funding_deadline,
    goods: body.goods,
    milestones: milestones.map((milestone) => ({
      dispute_window_days: milestone.dispute_window_days,
      evidence_kind: milestone.evidence_kind,
      position: milestone.position,
      title: milestone.title,
      usd_cents: milestone.usd_cents,
    })),
    performance_deadline: body.performance_deadline,
    reviewer_name: body.reviewer_name,
    usd_cents: body.usd_cents,
  });
}

export function parseTermsBody(input: {
  goods: string;
  usdCents: string;
  reviewerName: string;
  fundingDeadline: string | null;
  performanceDeadline: string | null;
  milestones: { title: string; usdCents: string; evidenceKind: string; disputeWindowDays?: number }[];
}): { ok: true; body: TermsBody } | { ok: false; error: string } {
  const goods = input.goods.trim();
  const reviewerName = input.reviewerName.trim();
  if (!goods || goods.length > 240) {
    return { ok: false, error: 'Enter the goods.' };
  }
  if (!reviewerName || reviewerName.length > 80) {
    return { ok: false, error: 'Enter the reviewer.' };
  }
  if (!CENTS.test(input.usdCents) || input.usdCents === '0') {
    return { ok: false, error: 'Enter the trade amount in cents.' };
  }
  if (input.fundingDeadline && !DAY.test(input.fundingDeadline)) {
    return { ok: false, error: 'The funding deadline must be a calendar date.' };
  }
  if (input.performanceDeadline && !DAY.test(input.performanceDeadline)) {
    return { ok: false, error: 'The performance deadline must be a calendar date.' };
  }
  if (input.milestones.length < 1 || input.milestones.length > 4) {
    return { ok: false, error: 'A trade has one to four milestones.' };
  }
  const milestones: TermsMilestone[] = [];
  let total = 0n;
  for (const [index, milestone] of input.milestones.entries()) {
    const title = milestone.title.trim();
    if (!title || title.length > 80) {
      return { ok: false, error: 'Enter each milestone title.' };
    }
    if (!CENTS.test(milestone.usdCents)) {
      return { ok: false, error: 'Enter each milestone amount in cents.' };
    }
    if (!(EVIDENCE_KINDS as readonly string[]).includes(milestone.evidenceKind)) {
      return { ok: false, error: 'Choose an evidence requirement for each milestone.' };
    }
    const windowDays = milestone.disputeWindowDays ?? 7;
    if (!(DISPUTE_WINDOWS as readonly number[]).includes(windowDays)) {
      return { ok: false, error: 'The review window is 7 or 14 days.' };
    }
    total += BigInt(milestone.usdCents);
    milestones.push({
      position: index + 1,
      title,
      usd_cents: milestone.usdCents.replace(/^0+(?=\d)/, ''),
      evidence_kind: milestone.evidenceKind as TermsMilestone['evidence_kind'],
      dispute_window_days: windowDays as TermsMilestone['dispute_window_days'],
    });
  }
  const tradeCents = input.usdCents.replace(/^0+(?=\d)/, '');
  if (total !== BigInt(tradeCents)) {
    return { ok: false, error: 'The milestone amounts must add up to the trade amount.' };
  }
  return {
    ok: true,
    body: {
      goods,
      usd_cents: tradeCents,
      reviewer_name: reviewerName,
      funding_deadline: input.fundingDeadline,
      performance_deadline: input.performanceDeadline,
      milestones,
    },
  };
}

export function fundedEscrow(status: string): boolean {
  return status === 'funded' || status === 'released' || status === 'refunded' || status === 'closed';
}

export function tradeSafeSignerSet(owners: readonly string[]): { ok: true; owners: [string, string, string] } | { ok: false; error: string } {
  if (owners.length !== 3) {
    return { ok: false, error: 'A trade Safe needs exactly three distinct signer addresses before deployment.' };
  }
  try {
    const checksummed = owners.map((owner) => getAddress(owner));
    if (new Set(checksummed.map((owner) => owner.toLowerCase())).size !== 3) {
      return { ok: false, error: 'A trade Safe needs exactly three distinct signer addresses before deployment.' };
    }
    return { ok: true, owners: [checksummed[0], checksummed[1], checksummed[2]] };
  } catch {
    return { ok: false, error: 'Each Safe signer must be an Ethereum address.' };
  }
}
