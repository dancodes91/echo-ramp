/** Permission rules for a shared counterparty workspace. Membership is not a signature. */

export type WorkspaceRole = 'admin' | 'member';
export type TradeAccess = 'view_message' | 'view_message_attach';

export type TradeParty = {
  importerAccountId: string;
  exporterAccountId: string;
};

export type ParticipantGrant = {
  access: TradeAccess;
  canSignTerms: boolean;
  canSignSafe: boolean;
};

const FINANCE_KEY = /"(?:bridge|factoring|tenor_days|advance_cents|private_finance)"/;

export function canReadWorkspace(status: string | null): boolean {
  return status === 'active' || status === 'pending';
}

export function canStartTrade(role: WorkspaceRole | null): boolean {
  return role === 'admin' || role === 'member';
}

export function isPartyAccount(trade: TradeParty, accountIds: readonly string[]): boolean {
  return accountIds.some((accountId) => accountId === trade.importerAccountId || accountId === trade.exporterAccountId);
}

export function canReadTrade(input: {
  trade: TradeParty;
  accountIds: readonly string[];
  participantAccess: TradeAccess | null;
}): boolean {
  return isPartyAccount(input.trade, input.accountIds) || input.participantAccess != null;
}

export function canPostTradeMessage(input: {
  trade: TradeParty;
  accountIds: readonly string[];
  participantAccess: TradeAccess | null;
}): boolean {
  return canReadTrade(input);
}

export function canAttachTradeDocument(input: {
  trade: TradeParty;
  accountIds: readonly string[];
  participantAccess: TradeAccess | null;
}): boolean {
  if (isPartyAccount(input.trade, input.accountIds)) {
    return true;
  }
  return input.participantAccess === 'view_message_attach';
}

export function canSignTradeTerms(canSignTerms: boolean): boolean {
  return canSignTerms;
}

export function guestGrant(access: TradeAccess): ParticipantGrant {
  return { access, canSignTerms: false, canSignSafe: false };
}

export function sharedPayloadHasPrivateFinance(payload: unknown): boolean {
  return FINANCE_KEY.test(JSON.stringify(payload));
}

export function financeVisibleToCaller<T extends { accountId: string }>(
  rows: readonly T[],
  callerAccountIds: readonly string[],
): T | null {
  return rows.find((row) => callerAccountIds.includes(row.accountId)) ?? null;
}
