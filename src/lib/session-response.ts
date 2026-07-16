import { EchoSession, SessionDirection, SessionState, UserWallet } from '../types/index.js';

export function deriveRequiredActions(state: SessionState, direction?: SessionDirection): string[] {
  switch (state) {
    case SessionState.KycRequired:
      return ['kyc'];
    case SessionState.ComplianceHandoffPending:
      return ['submit_compliance_pack'];
    case SessionState.ComplianceHandoffOk:
    case SessionState.NamedAccountPending:
      return ['provision_named_account'];
    case SessionState.CompliancePending:
      return ['await_compliance_clearance'];
    case SessionState.BankLinkRequired:
      return ['bank_link'];
    case SessionState.WalletRequired:
      // Both names are emitted: 'wallet' (widget step router) and
      // 'register_wallet' (public API naming).
      return ['wallet', 'register_wallet'];
    case SessionState.QuoteRequested:
    case SessionState.QuoteReady:
      return ['quote'];
    case SessionState.OrderPending:
    case SessionState.OrderFilled:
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
  state: string;
  required_actions: string[];
  created_at: string;
}

export interface SessionDetailApiResponse extends CreateSessionApiResponse {
  integrator_user_id?: string;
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
}

export interface SessionWalletSummary {
  id: string;
  address: string;
  chain: string;
  asset: string;
  status: 'approved';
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
  kyc: SessionKycSummary;
  named_account: SessionNamedAccountSummary | null;
  wallets: SessionWalletSummary[];
  active_quote: SessionActiveQuoteSummary | null;
  active_order: SessionActiveOrderSummary | null;
}

export function toCreateSessionResponse(
  session: EchoSession,
  clientToken: string,
): CreateSessionApiResponse {
  return {
    session_id: session.id,
    client_token: clientToken,
    state: session.state,
    required_actions: deriveRequiredActions(session.state, session.direction),
    created_at: session.createdAt.toISOString(),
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
  kyc: SessionKycSummary;
  namedAccount: SessionNamedAccountSummary | null;
  wallets: UserWallet[];
  activeQuote?: SessionActiveQuoteSummary | null;
  activeOrder?: SessionActiveOrderSummary | null;
}): ClientSessionApiResponse {
  return {
    ...toSessionDetailResponse(input.session, input.clientToken, input.integratorUserId),
    kyc: input.kyc,
    named_account: input.namedAccount,
    wallets: input.wallets.map((wallet) => ({
      id: wallet.id,
      address: wallet.address,
      chain: wallet.chain,
      asset: wallet.asset,
      status: 'approved',
    })),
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
    return SessionState.WalletRequired;
  }
  return SessionState.KycRequired;
}
