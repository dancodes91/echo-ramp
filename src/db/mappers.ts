import {
  AccountAccess,
  AuditLog,
  ChainTransaction,
  ChainTransactionDirection,
  ChainTransactionStatus,
  EarnPosition,
  EarnPositionStatus,
  FiatAccountStatus,
  FiatDepositAccount,
  FiatPayoutAccount,
  MovementDirection,
  MovementStatus,
  PrivyIdentity,
  ProviderCapability,
  ProviderConnection,
  ProviderConnectionStatus,
  RailFeeComponent,
  RailOrder,
  RailOrderEvent,
  RailQuote,
  RailQuoteStatus,
  VerificationStatus,
  VerificationSubjectType,
  WalletAction,
  WalletActionKind,
  BusinessKybApplication,
  BusinessKybIntent,
  BusinessKycCountry,
  BusinessKybRelationship,
  BusinessKybStatus,
  CompliancePackRecord,
  ComplianceSubmission,
  EchoAccount,
  EchoOrder,
  EchoQuote,
  EchoSession,
  EndUser,
  IntegratorAccount,
  KycLevel,
  KycStatus,
  LedgerEvent,
  NamedFiatAccount,
  RoutingProvider,
  UserBankLink,
  UserWallet,
} from '../types/index.js';
import type { QueryResultRow } from 'pg';

import { moneyFromBaseUnits, rateFromRatio, type Money, type Rate } from '../domain/money.js';

export interface KycProfile {
  id: string;
  userId: string;
  sumsubApplicantId: string;
  level: KycLevel;
  status: KycStatus;
  rawSnapshot: Record<string, unknown>;
  createdAt: Date;
  updatedAt: Date;
}


export function mapIntegrator(row: QueryResultRow): IntegratorAccount {
  return {
    id: row.id,
    name: row.name,
    apiKeyHash: row.api_key_hash,
    apiKeyPrefix: row.api_key_prefix ?? null,
    revenueShareBps: row.revenue_share_bps,
    status: row.status,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function mapIntegratorWithSecret(row: QueryResultRow): IntegratorAccount & { apiSecretEncrypted: string } {
  return {
    ...mapIntegrator(row),
    apiSecretEncrypted: row.api_secret_encrypted,
  };
}

export function mapEndUser(row: QueryResultRow): EndUser {
  return {
    id: row.id,
    integratorId: row.integrator_id,
    integratorUserId: row.integrator_user_id,
    status: row.status,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function mapSession(row: QueryResultRow): EchoSession {
  return {
    id: row.id,
    integratorId: row.integrator_id,
    userId: row.user_id,
    accountId: row.account_id,
    direction: row.direction,
    sourceAsset: row.source_asset,
    targetAsset: row.target_asset,
    amountNumeric: row.amount_numeric,
    amountCurrency: row.amount_currency,
    state: row.state,
    subStatus: (row.sub_status ?? {}) as EchoSession['subStatus'],
    corridor: row.corridor,
    metadata: row.metadata ?? {},
    idempotencyKey: row.idempotency_key,
    clientTokenVersion: row.client_token_version,
    expiresAt: row.expires_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function mapKycProfile(row: QueryResultRow): KycProfile {
  return {
    id: row.id,
    userId: row.user_id,
    sumsubApplicantId: row.sumsub_applicant_id,
    level: row.level,
    status: row.status,
    rawSnapshot: row.raw_snapshot ?? {},
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function mapCompliancePack(row: QueryResultRow): CompliancePackRecord {
  return {
    id: row.id,
    userId: row.user_id,
    accountId: row.account_id ?? null,
    pack: row.pack ?? {},
    version: row.version,
    createdAt: row.created_at,
  };
}

export function mapComplianceSubmission(row: QueryResultRow): ComplianceSubmission {
  return {
    id: row.id,
    packId: row.pack_id,
    userId: row.user_id,
    accountId: row.account_id ?? null,
    partner: row.partner,
    externalRef: row.external_ref,
    status: row.status,
    submittedAt: row.submitted_at,
    resolvedAt: row.resolved_at,
  };
}

export function mapBusinessKybApplication(row: QueryResultRow): BusinessKybApplication {
  return {
    id: row.id,
    accountId: row.account_id,
    applicantUserId: row.applicant_user_id,
    legalName: row.legal_name,
    registrationNumber: row.registration_number,
    country: row.country as BusinessKycCountry,
    applicantRelationship: row.applicant_relationship as BusinessKybRelationship,
    identityProvider: row.sumsub_applicant_id ? 'sumsub' : null,
    providerApplicantId: row.sumsub_applicant_id ?? null,
    providerExternalUserId: row.sumsub_external_user_id,
    providerReviewStatus: row.sumsub_review_status ?? null,
    providerReviewAnswer: row.sumsub_review_answer ?? null,
    providerReviewRejectType: row.sumsub_review_reject_type ?? null,
    sumsubApplicantId: row.sumsub_applicant_id ?? null,
    sumsubExternalUserId: row.sumsub_external_user_id,
    status: row.status as BusinessKybStatus,
    sumsubReviewStatus: row.sumsub_review_status ?? null,
    sumsubReviewAnswer: row.sumsub_review_answer ?? null,
    sumsubReviewRejectType: row.sumsub_review_reject_type ?? null,
    partnerStatus: row.partner_status,
    productIntent: (row.product_intent ?? {}) as BusinessKybIntent,
    rejectionReason: row.rejection_reason ?? null,
    providerSnapshot: row.provider_snapshot ?? {},
    version: row.version,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function mapUserBankLink(row: QueryResultRow): UserBankLink {
  return {
    id: row.id,
    userId: row.user_id,
    accountId: row.account_id,
    provider: row.provider,
    providerTokenEncrypted: row.provider_token_encrypted,
    providerItemId: row.provider_item_id,
    providerAccountId: row.provider_account_id,
    maskedAccountNumber: row.masked_account_number,
    institutionName: row.institution_name,
    status: row.status,
    linkedAt: row.linked_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function mapUserWallet(row: QueryResultRow): UserWallet {
  return {
    id: row.id,
    userId: row.user_id,
    accountId: row.account_id,
    address: row.address,
    chain: row.chain,
    asset: row.asset,
    provider: row.provider ?? null,
    externalWalletId: row.external_wallet_id ?? null,
    externalId: row.external_id ?? null,
    entityType: (row.entity_type as VerificationSubjectType | null) ?? null,
    entityId: row.entity_id ?? null,
    entityAssignedAt: row.entity_assigned_at ?? null,
    createdAt: row.created_at,
  };
}

export function mapNamedFiatAccount(row: QueryResultRow): NamedFiatAccount {
  return {
    id: row.id,
    userId: row.user_id,
    accountId: row.account_id,
    accountIdentifier: row.account_identifier,
    currency: row.currency,
    provider: row.provider,
    bcbCorrelationId: row.bcb_correlation_id,
    status: row.status,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function mapQuote(row: QueryResultRow): EchoQuote {
  return {
    id: row.id,
    sessionId: row.session_id,
    providerQuoteId: row.provider_quote_id,
    routingProvider: row.routing_provider as RoutingProvider,
    pair: row.pair,
    direction: row.direction,
    deskRate: row.desk_rate,
    feeEchoBps: row.fee_echo_bps,
    feeIntegratorBps: row.fee_integrator_bps,
    totalRate: row.total_rate,
    fiatAmount: row.fiat_amount,
    cryptoAmount: row.crypto_amount,
    expiresAt: row.expires_at,
    status: row.status,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function mapOrder(row: QueryResultRow): EchoOrder {
  return {
    id: row.id,
    sessionId: row.session_id,
    quoteId: row.quote_id,
    providerOrderId: row.provider_order_id,
    direction: row.direction,
    fiatAmount: row.fiat_amount,
    cryptoAmount: row.crypto_amount,
    userWalletId: row.user_wallet_id,
    routingProvider: row.routing_provider as RoutingProvider | null,
    complianceStatus: row.compliance_status,
    programmeDepositAddress: row.programme_deposit_address,
    status: row.status,
    txHash: row.tx_hash,
    filledAt: row.filled_at,
    settledAt: row.settled_at,
    failureReason: row.failure_reason,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function mapLedgerEvent(row: QueryResultRow): LedgerEvent {
  return {
    id: row.id,
    sessionId: row.session_id ?? null,
    userId: row.user_id ?? null,
    integratorId: row.integrator_id ?? null,
    accountId: row.account_id ?? null,
    orderId: row.order_id ?? null,
    transferId: row.transfer_id ?? null,
    chainTransactionId: row.chain_transaction_id ?? null,
    walletActionId: row.wallet_action_id ?? null,
    railOrderId: row.rail_order_id ?? null,
    eventType: row.event_type,
    asset: row.asset,
    amount: row.amount,
    amountBase: row.amount_base == null ? null : BigInt(String(row.amount_base)),
    amountDecimals: row.amount_decimals ?? null,
    direction: row.direction ?? null,
    counterparty: row.counterparty,
    referenceId: row.reference_id,
    txHash: row.tx_hash ?? null,
    status: row.status ?? 'completed',
    metadata: row.metadata ?? {},
    createdAt: row.created_at,
  };
}

export function mapAccount(row: QueryResultRow): EchoAccount {
  return {
    id: row.id,
    integratorId: row.integrator_id,
    type: row.type,
    displayName: row.display_name,
    ownerUserId: row.owner_user_id,
    status: row.status,
    settlement: (row.settlement as Record<string, unknown> | null) ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function mapAccountAccess(row: QueryResultRow): AccountAccess {
  return {
    id: row.id,
    accountId: row.account_id,
    userId: row.user_id,
    role: row.role,
    status: row.status,
    grantedAt: row.granted_at,
    grantedBy: row.granted_by ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function mapAuditLog(row: QueryResultRow): AuditLog {
  return {
    id: row.id,
    actorType: row.actor_type,
    actorId: row.actor_id ?? null,
    action: row.action,
    resourceType: row.resource_type,
    resourceId: row.resource_id ?? null,
    changes: row.changes ?? {},
    ipAddress: row.ip_address != null ? String(row.ip_address) : null,
    createdAt: row.created_at,
  };
}

// ─── Rail model ──────────────────────────────────────────────────────────────

/**
 * `pg` returns NUMERIC as a string, never a JS number, which is exactly what we
 * want: the base units go straight into a `Money` as a bigint without ever
 * passing through a float. Every amount in the rail tables is folded here from
 * its (amount, decimals) column pair, so no caller can see the halves apart.
 */
function mapMoney(base: unknown, decimals: unknown, asset: string): Money {
  return moneyFromBaseUnits(String(base), Number(decimals), asset);
}

function mapOptionalMoney(base: unknown, decimals: unknown, asset: unknown): Money | null {
  if (base === null || base === undefined || typeof asset !== 'string') {
    return null;
  }
  return mapMoney(base, decimals, asset);
}

function mapRate(row: QueryResultRow, from: string, to: string): Rate {
  return rateFromRatio(BigInt(String(row.rate_numerator)), BigInt(String(row.rate_denominator)), from, to);
}

/** Block numbers are far below 2^53, so a JS number is exact here. */
function mapBlockNumber(value: unknown): number | null {
  return value === null || value === undefined ? null : Number(value);
}

export function mapProviderConnection(row: QueryResultRow): ProviderConnection {
  return {
    id: row.id,
    accountId: row.account_id,
    provider: row.provider,
    capability: row.capability as ProviderCapability,
    externalRef: row.external_ref ?? null,
    status: row.status as ProviderConnectionStatus,
    verificationStatus: row.verification_status as VerificationStatus,
    providerStatus: row.provider_status ?? null,
    feeBand: row.fee_band ?? null,
    failureReason: row.failure_reason ?? null,
    metadata: row.metadata ?? {},
    connectedAt: row.connected_at ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function mapPrivyIdentity(row: QueryResultRow): PrivyIdentity {
  return {
    id: row.id,
    userId: row.user_id,
    privyDid: row.privy_did,
    privyUserId: row.privy_user_id ?? null,
    kycStatus: row.kyc_status as VerificationStatus,
    subjectType: row.subject_type as VerificationSubjectType,
    capabilities: row.capabilities ?? {},
    providerSnapshot: row.provider_snapshot ?? {},
    kycUpdatedAt: row.kyc_updated_at ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapFeeBreakdown(raw: unknown, decimals: unknown, asset: string): RailFeeComponent[] {
  if (!Array.isArray(raw)) {
    return [];
  }
  return raw.flatMap((entry): RailFeeComponent[] => {
    if (typeof entry !== 'object' || entry === null) {
      return [];
    }
    const component = entry as { kind?: unknown; amount?: unknown };
    if (typeof component.kind !== 'string' || component.amount === undefined) {
      return [];
    }
    return [{ kind: component.kind, amount: mapMoney(component.amount, decimals, asset) }];
  });
}

export function mapRailQuote(row: QueryResultRow): RailQuote {
  return {
    id: row.id,
    accountId: row.account_id,
    userId: row.user_id,
    provider: row.provider,
    direction: row.direction as MovementDirection,
    corridor: row.corridor,
    fiat: mapMoney(row.fiat_amount, row.fiat_decimals, row.fiat_currency),
    crypto: mapMoney(row.crypto_amount, row.crypto_decimals, row.asset),
    rate: mapRate(row, row.fiat_currency, row.asset),
    feeTotal: mapMoney(row.fee_total, row.fee_decimals, row.fee_asset),
    feeBreakdown: mapFeeBreakdown(row.fee_breakdown, row.fee_decimals, row.fee_asset),
    asset: row.asset,
    chain: row.chain,
    providerQuoteRef: row.provider_quote_ref ?? null,
    providerSnapshot: row.provider_snapshot ?? {},
    status: row.status as RailQuoteStatus,
    expiresAt: row.expires_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function mapRailOrder(row: QueryResultRow): RailOrder {
  return {
    id: row.id,
    accountId: row.account_id,
    userId: row.user_id,
    railQuoteId: row.rail_quote_id ?? null,
    provider: row.provider,
    direction: row.direction as MovementDirection,
    corridor: row.corridor,
    fiat: mapMoney(row.fiat_amount, row.fiat_decimals, row.fiat_currency),
    crypto: mapMoney(row.crypto_amount, row.crypto_decimals, row.asset),
    asset: row.asset,
    chain: row.chain,
    walletId: row.wallet_id ?? null,
    providerRef: row.provider_ref ?? null,
    externalReference: row.external_reference,
    idempotencyKey: row.idempotency_key ?? null,
    fiatDepositAccountId: row.fiat_deposit_account_id ?? null,
    fiatPayoutAccountId: row.fiat_payout_account_id ?? null,
    instructions: row.instructions ?? {},
    instructionsExpireAt: row.instructions_expire_at ?? null,
    status: row.status as MovementStatus,
    providerStatus: row.provider_status ?? null,
    failureReason: row.failure_reason ?? null,
    refundTxHash: row.refund_tx_hash ?? null,
    submittedAt: row.submitted_at ?? null,
    confirmedAt: row.confirmed_at ?? null,
    failedAt: row.failed_at ?? null,
    settlementMode: row.settlement_mode ?? null,
    settlementAddress: row.settlement_address ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function mapRailOrderEvent(row: QueryResultRow): RailOrderEvent {
  return {
    id: row.id,
    railOrderId: row.rail_order_id,
    fromStatus: (row.from_status as MovementStatus | null) ?? null,
    toStatus: row.to_status as MovementStatus,
    reason: row.reason,
    providerStatus: row.provider_status ?? null,
    webhookInboxId: row.webhook_inbox_id ?? null,
    metadata: row.metadata ?? {},
    createdAt: row.created_at,
  };
}

export function mapChainTransaction(row: QueryResultRow): ChainTransaction {
  return {
    id: row.id,
    accountId: row.account_id,
    initiatedBy: row.initiated_by ?? null,
    chain: row.chain,
    txHash: row.tx_hash,
    logIndex: row.log_index ?? null,
    direction: row.direction as ChainTransactionDirection,
    fromAddress: row.from_address,
    toAddress: row.to_address,
    tokenAddress: row.token_address,
    amount: mapMoney(row.amount, row.decimals, row.asset),
    blockNumber: mapBlockNumber(row.block_number),
    confirmations: row.confirmations,
    requiredConfirmations: row.required_confirmations,
    status: row.status as ChainTransactionStatus,
    railOrderId: row.rail_order_id ?? null,
    failureReason: row.failure_reason ?? null,
    firstSeenAt: row.first_seen_at,
    confirmedAt: row.confirmed_at ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function mapFiatDepositAccount(row: QueryResultRow): FiatDepositAccount {
  return {
    id: row.id,
    accountId: row.account_id,
    userId: row.user_id,
    walletId: row.wallet_id ?? null,
    provider: row.provider,
    providerRef: row.provider_ref,
    currency: row.currency,
    rail: row.rail,
    destinationAsset: row.destination_asset,
    destinationChain: row.destination_chain,
    displaySummary: row.display_summary ?? {},
    detailsEncrypted: row.details_encrypted ?? null,
    reusable: row.reusable,
    expiresAt: row.expires_at ?? null,
    status: row.status as FiatAccountStatus,
    failureReason: row.failure_reason ?? null,
    metadata: row.metadata ?? {},
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function mapFiatPayoutAccount(row: QueryResultRow): FiatPayoutAccount {
  return {
    id: row.id,
    accountId: row.account_id,
    userId: row.user_id,
    provider: row.provider,
    providerRef: row.provider_ref ?? null,
    rail: row.rail,
    currency: row.currency,
    country: row.country ?? null,
    holderName: row.holder_name ?? null,
    maskedIdentifier: row.masked_identifier,
    detailsEncrypted: row.details_encrypted ?? null,
    verificationStatus: row.verification_status as VerificationStatus,
    status: row.status as FiatAccountStatus,
    failureReason: row.failure_reason ?? null,
    metadata: row.metadata ?? {},
    lastUsedAt: row.last_used_at ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function mapEarnPosition(row: QueryResultRow): EarnPosition {
  return {
    id: row.id,
    accountId: row.account_id,
    userId: row.user_id,
    walletId: row.wallet_id ?? null,
    provider: row.provider,
    protocol: row.protocol,
    vaultRef: row.vault_ref,
    vaultName: row.vault_name ?? null,
    chain: row.chain,
    principal: mapMoney(row.principal_amount, row.decimals, row.asset),
    balance: mapMoney(row.balance_amount, row.decimals, row.asset),
    apyBps: row.apy_bps ?? null,
    apyObservedAt: row.apy_observed_at ?? null,
    status: row.status as EarnPositionStatus,
    providerSnapshot: row.provider_snapshot ?? {},
    lastSyncedAt: row.last_synced_at ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function mapWalletAction(row: QueryResultRow): WalletAction {
  return {
    id: row.id,
    accountId: row.account_id,
    userId: row.user_id,
    walletId: row.wallet_id ?? null,
    provider: row.provider,
    providerActionId: row.provider_action_id ?? null,
    kind: row.kind as WalletActionKind,
    chain: row.chain ?? null,
    amount: mapOptionalMoney(row.amount, row.decimals, row.asset),
    targetAmount: mapOptionalMoney(row.target_amount, row.target_decimals, row.target_asset),
    targetChain: row.target_chain ?? null,
    status: row.status as MovementStatus,
    providerStatus: row.provider_status ?? null,
    txHash: row.tx_hash ?? null,
    railOrderId: row.rail_order_id ?? null,
    earnPositionId: row.earn_position_id ?? null,
    fiatDepositAccountId: row.fiat_deposit_account_id ?? null,
    fiatPayoutAccountId: row.fiat_payout_account_id ?? null,
    idempotencyKey: row.idempotency_key ?? null,
    failureReason: row.failure_reason ?? null,
    metadata: row.metadata ?? {},
    submittedAt: row.submitted_at ?? null,
    confirmedAt: row.confirmed_at ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

