import type { KybPackDraft } from '../schemas/kyb-pack.schema.js';

export type KybPackStatus = 'draft' | 'submitted';

export interface AccountKybPack {
  id: string;
  accountId: string;
  status: KybPackStatus;
  pack: KybPackDraft;
  submittedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface KybPackView {
  account_id: string;
  status: KybPackStatus;
  pack: KybPackDraft;
  submitted_at: string | null;
  updated_at: string;
}

export function contactEmailFromPack(pack: KybPackDraft | null | undefined): string | null {
  const email = pack?.contactEmail?.trim().toLowerCase();
  return email && email.includes('@') ? email : null;
}
