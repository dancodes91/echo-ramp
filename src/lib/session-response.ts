import {
  EchoSession,
  SessionDirection,
  SessionState,
  SessionSubStatus,
  UserWallet,
} from '../types/index.js';
import {
  readStoredSettlement,
  toPublicSettlementView,
  type SettlementPublicView,
} from '../domain/settlement.js';

export function deriveRequiredActions(
  state: SessionState,
  direction?: SessionDirection,
  subStatus: SessionSubStatus = {},
): string[] {
  switch (state) {
    case SessionState.KycPending:
      return ['kyc'];
    case SessionState.Onboarding: {
      if (subStatus.bank_link === 'required') {
        return ['bank_link'];
      }
      if (subStatus.wallet === 'required') {
        return ['wallet', 'register_wallet'];
      }
      if (subStatus.named_account === 'pending' || subStatus.named_account === 'failed') {
        return ['provision_named_account'];
      }
      if (subStatus.compliance_handoff === 'ok') {
        return ['provision_named_account'];
      }
      if (subStatus.compliance_handoff === 'pending') {
        return ['submit_compliance_pack'];
      }
      return ['submit_compliance_pack'];
    }
    case SessionState.FundingPending:
      return ['await_compliance_clearance', 'order'];
    case SessionState.ReadyForQuote:
    case SessionState.QuotePending:
    case SessionState.QuoteReceived:
      return ['quote'];
    case SessionState.Funded:
    case SessionState.Screening:
    case SessionState.Converting:
    case SessionState.Converted:
    case SessionState.Settling:
    case SessionState.Settled:
      return ['order'];
    default:
      if (direction === SessionDirection.WalletToWallet) {
        return ['transfer'];
      }
      return [];
  }
}

export interface CreateSessionApiResponse {
  session_id: string;
  client_token: string;
  /** Canonical phase. */
  state: string;
  /** Alias of state (canonical phase). */
  status: string;
  /** Provider / instrument detail for the current phase. */
  sub_status: SessionSubStatus;
  required_actions: string[];
  created_at: string;
  settlement: SettlementPublicView;
}

export interface SessionDetailApiResponse extends CreateSessionApiResponse {
  integrator_user_id?: string;
  account_id: string;
  direction: string;
  source_asset: string;
  target_asset: string;
  amount: string | null;
  currency: string | null;
  corridor: string;
  metadata: Record<string, unknown>;
  expires_at: string;
  updated_at: string;
}

export interface SessionKycSummary {
  level: string | null;
  status: string | null;
}

export interface SessionNamedAccountSummary {
  id: string;
  account_identifier: string;
  currency: string;
  provider: string;
  status: string;
  /** Fiat provider balances when that provider exposes them; never fabricated. */
  available_balance: string | null;
  pending_balance: string | null;
  /** Include when paying in so the deposit matches this VA. */
  payment_reference: string | null;
}

export interface SessionWalletSummary {
  id: string;
  address: string;
  chain: string;
  asset: string;
  status: 'approved';
  provider: string | null;
  external_wallet_id: string | null;
  external_id: string | null;
  entity_type: string | null;
  entity_id: string | null;
}

export function toWalletClientPayload(wallet: UserWallet): SessionWalletSummary {
  return {
    id: wallet.id,
    address: wallet.address,
    chain: wallet.chain,
    asset: wallet.asset,
    status: 'approved',
    provider: wallet.provider ?? null,
    external_wallet_id: wallet.externalWalletId ?? null,
    external_id: wallet.externalId ?? null,
    entity_type: wallet.entityType ?? null,
    entity_id: wallet.entityId ?? null,
  };
}

export interface SessionActiveQuoteSummary {
  quote_id: string;
  status: string;
  expires_at: string;
  fiat_amount: string;
  crypto_amount: string;
  desk_rate: string;
}

export interface SessionActiveOrderSummary {
  order_id: string;
  status: string;
  compliance_status: string | null;
  programme_deposit_address: string | null;
  tx_hash: string | null;
}

export interface ClientSessionApiResponse extends SessionDetailApiResponse {
  account: {
    id: string;
    type: string;
    display_name: string;
  } | null;
  kyc: SessionKycSummary;
  named_account: SessionNamedAccountSummary | null;
  wallets: SessionWalletSummary[];
  active_quote: SessionActiveQuoteSummary | null;
  active_order: SessionActiveOrderSummary | null;
}

export function settlementViewFromSession(session: EchoSession): SettlementPublicView {
  const config = readStoredSettlement(session.metadata.settlement);
  return toPublicSettlementView(config, config ? 'session' : 'none');
}

export function toCreateSessionResponse(
  session: EchoSession,
  clientToken: string,
): CreateSessionApiResponse {
  return {
    session_id: session.id,
    client_token: clientToken,
    state: session.state,
    status: session.state,
    sub_status: session.subStatus ?? {},
    required_actions: deriveRequiredActions(session.state, session.direction, session.subStatus),
    created_at: session.createdAt.toISOString(),
    settlement: settlementViewFromSession(session),
  };
}

export function toSessionDetailResponse(
  session: EchoSession,
  clientToken: string | null,
  integratorUserId?: string,
): SessionDetailApiResponse {
  return {
    ...toCreateSessionResponse(session, clientToken ?? ''),
    client_token: clientToken ?? '',
    integrator_user_id: integratorUserId,
    account_id: session.accountId,
    direction: session.direction,
    source_asset: session.sourceAsset,
    target_asset: session.targetAsset,
    amount: session.amountNumeric,
    currency: session.amountCurrency,
    corridor: session.corridor,
    metadata: session.metadata,
    expires_at: session.expiresAt.toISOString(),
    updated_at: session.updatedAt.toISOString(),
  };
}

export function toClientSessionResponse(input: {
  session: EchoSession;
  clientToken: string;
  integratorUserId?: string;
  account?: { id: string; type: string; display_name: string } | null;
  kyc: SessionKycSummary;
  namedAccount: SessionNamedAccountSummary | null;
  wallets: UserWallet[];
  activeQuote?: SessionActiveQuoteSummary | null;
  activeOrder?: SessionActiveOrderSummary | null;
}): ClientSessionApiResponse {
  return {
    ...toSessionDetailResponse(input.session, input.clientToken, input.integratorUserId),
    account: input.account ?? null,
    kyc: input.kyc,
    named_account: input.namedAccount,
    wallets: input.wallets.map(toWalletClientPayload),
    active_quote: input.activeQuote ?? null,
    active_order: input.activeOrder ?? null,
  };
}

export function inferCorridor(currency: string, explicitCorridor?: string): string {
  if (explicitCorridor) {
    return explicitCorridor.toUpperCase();
  }

  switch (currency.toUpperCase()) {
    case 'USD':
      return 'US';
    case 'GBP':
      return 'GB';
    case 'EUR':
      return 'EU';
    default:
      return 'US';
  }
}

export function initialSessionState(direction: string): SessionState {
  if (direction === 'wallet_to_wallet') {
    return SessionState.Onboarding;
  }
  return SessionState.KycPending;
}

export function initialSubStatus(direction: string): SessionSubStatus {
  if (direction === 'wallet_to_wallet') {
    return { wallet: 'required' };
  }
  return {};
}
