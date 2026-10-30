import type { Money, Rate } from '../domain/money.js';

// ─── Enums ───────────────────────────────────────────────────────────────────

/** Canonical session phases — provider steps live in SessionSubStatus. */
export enum SessionState {
  Created = 'created',
  KycPending = 'kyc_pending',
  KycApproved = 'kyc_approved',
  Onboarding = 'onboarding',
  ReadyForQuote = 'ready_for_quote',
  QuotePending = 'quote_pending',
  QuoteReceived = 'quote_received',
  FundingPending = 'funding_pending',
  Funded = 'funded',
  Screening = 'screening',
  Converting = 'converting',
  Converted = 'converted',
  Settling = 'settling',
  Settled = 'settled',
  Completed = 'completed',
  Failed = 'failed',
  Cancelled = 'cancelled',
}

/** Programme / instrument detail for the current phase (not top-level state). */
export interface SessionSubStatus {
  compliance_handoff?: 'pending' | 'ok';
  named_account?: 'pending' | 'active' | 'failed';
  bank_link?: 'required' | 'linked';
  wallet?: 'required' | 'registered';
  funding_leg?: 'fiat' | 'crypto' | 'awaiting_clearance';
  partner?: string;
}

export enum SessionDirection {
  OnRamp = 'on_ramp',
  OffRamp = 'off_ramp',
  WalletToWallet = 'wallet_to_wallet',
}

export enum OrderStatus {
  PendingSubmission = 'pending_submission',
  Submitted = 'submitted',
  CompliancePending = 'compliance_pending',
  PartiallyFilled = 'partially_filled',
  Filled = 'filled',
  Failed = 'failed',
  Settled = 'settled',
  Cancelled = 'cancelled',
}

export enum QuoteStatus {
  Pending = 'pending',
  Ready = 'ready',
  Accepted = 'accepted',
  Expired = 'expired',
  Rejected = 'rejected',
}

export enum KycLevel {
  Basic = 'basic',
  Advanced = 'advanced',
}

/**
 * Legacy Sumsub-shaped KYC status used by the existing compliance handoff.
 * New provider work uses {@link VerificationStatus}.
 */
export enum KycStatus {
  Pending = 'pending',
  Approved = 'approved',
  Rejected = 'rejected',
}

export enum ComplianceSubmissionStatus {
  Pending = 'pending',
  Approved = 'approved',
  Rejected = 'rejected',
  Review = 'review',
}

export enum ComplianceCheckpointStatus {
  Pending = 'pending',
  Cleared = 'cleared',
  Rejected = 'rejected',
}

export enum RoutingProvider {
  Lydiam = 'lydiam',
  Bcb = 'bcb',
  RippleOtc = 'ripple_otc',
  OpenFx = 'openfx',
}

export enum IntegratorWebhookEvent {
  Created = 'created',
  QuoteReady = 'quote_ready',
  QuoteAccepted = 'quote_accepted',
  CompliancePending = 'compliance_pending',
  StatusChange = 'status_change',
  Completed = 'completed',
  Failed = 'failed',
}

export enum AssetType {
  Fiat = 'fiat',
  Crypto = 'crypto',
}

export enum IntegratorStatus {
  Active = 'active',
  Suspended = 'suspended',
}

export enum EndUserStatus {
  Active = 'active',
  Blocked = 'blocked',
}

export enum AccountType {
  Personal = 'personal',
  Business = 'business',
}

export enum AccountStatus {
  Active = 'active',
  Pending = 'pending',
  Suspended = 'suspended',
  Closed = 'closed',
}

export enum AccountAccessRole {
  Owner = 'owner',
  Admin = 'admin',
  Viewer = 'viewer',
}

export enum AccountAccessStatus {
  Active = 'active',
  Revoked = 'revoked',
}

export enum BankLinkStatus {
  Pending = 'pending',
  Linked = 'linked',
  Unlinked = 'unlinked',
}

export enum BankLinkProvider {
  PlaidUs = 'plaid_us',
  TruelayerUk = 'truelayer_uk',
  TinkEu = 'tink_eu',
  VoltUk = 'volt_uk',
}

export enum PaymentAuthorisationStatus {
  Initiated = 'initiated',
  Authorised = 'authorised',
  Completed = 'completed',
  Failed = 'failed',
}

export enum TransferStatus {
  Pending = 'pending',
  Submitted = 'submitted',
  Confirmed = 'confirmed',
  Failed = 'failed',
}

export enum LedgerEventType {
  FiatDeposit = 'fiat_deposit',
  FiatWithdrawal = 'fiat_withdrawal',
  CryptoDeposit = 'crypto_deposit',
  CryptoWithdrawal = 'crypto_withdrawal',
  OffRamp = 'off_ramp',
  OnRamp = 'on_ramp',
  InternalTransfer = 'internal_transfer',
  Fee = 'fee',
  StateChange = 'state_change',
}

export enum NamedAccountStatus {
  Pending = 'pending',
  Active = 'active',
  Closed = 'closed',
}

// ─── Canonical provider-neutral status ───────────────────────────────────────

/**
 * The one status any money movement is allowed to report, whatever the rail.
 *
 * Provider-native statuses (Honeycoin `chargeStatus`, Avenia ticket states,
 * OnMeta order states, Privy wallet actions) are mapped onto this in the
 * adapter and kept only as metadata.
 */
export enum MovementStatus {
  /** Recorded by Echo; nothing has been sent to the provider yet. */
  Created = 'created',
  /** Provider accepted the instruction; waiting on the payer or the chain. */
  Pending = 'pending',
  /** Funds are in flight — broadcast on-chain, or provider is paying out. */
  Submitted = 'submitted',
  /** Some but not all of the value was delivered. */
  PartiallyConfirmed = 'partially_confirmed',
  /** Fully delivered and reconciled. */
  Confirmed = 'confirmed',
  Failed = 'failed',
  Cancelled = 'cancelled',
  /** Payment window closed before funds arrived. */
  Expired = 'expired',
}

/** Which side the value is moving, independent of provider or corridor. */
export enum MovementDirection {
  /** Fiat in, crypto out to the user's wallet. */
  FiatToCrypto = 'fiat_to_crypto',
  /** Crypto in from the user's wallet, fiat out to a bank or wallet. */
  CryptoToFiat = 'crypto_to_fiat',
  CryptoToCrypto = 'crypto_to_crypto',
}

/**
 * Canonical KYC/KYB status across Privy/Bridge, Avenia, OnMeta and Sumsub.
 * Distinct from the legacy Sumsub-shaped {@link KycStatus}.
 */
export enum VerificationStatus {
  NotStarted = 'not_started',
  /** Submitted, awaiting the provider's automated decision. */
  Pending = 'pending',
  /** Escalated to manual review by the provider. */
  InReview = 'in_review',
  Approved = 'approved',
  Rejected = 'rejected',
  /** Previously approved but lapsed — OnMeta re-KYCs annually. */
  Expired = 'expired',
}

export enum VerificationSubjectType {
  Individual = 'individual',
  Business = 'business',
}

/**
 * What a provider is allowed to do for a subject once verified.
 * Mirrors Privy's capability model and is applied uniformly to every provider.
 */
export enum MovementCapability {
  FiatIn = 'fiat_in',
  FiatOut = 'fiat_out',
  CryptoIn = 'crypto_in',
  CryptoOut = 'crypto_out',
}

/** What a provider offers, used by the registry and the rail picker. */
export enum ProviderCapability {
  Wallet = 'wallet',
  Kyc = 'kyc',
  FiatIn = 'fiat_in',
  FiatOut = 'fiat_out',
  BankAccount = 'bank_account',
  Swap = 'swap',
  Earn = 'earn',
  BusinessPayments = 'business_payments',
}

// ─── Core domain interfaces ──────────────────────────────────────────────────

export interface EchoSession {
  id: string;
  integratorId: string;
  userId: string;
  accountId: string;
  direction: SessionDirection;
  sourceAsset: string;
  targetAsset: string;
  amountNumeric: string | null;
  amountCurrency: string | null;
  /** Canonical phase (provider-agnostic). */
  state: SessionState;
  /** Provider / instrument detail for the current phase. */
  subStatus: SessionSubStatus;
  corridor: string;
  metadata: Record<string, unknown>;
  idempotencyKey: string;
  clientTokenVersion: number;
  expiresAt: Date;
  createdAt: Date;
  updatedAt: Date;
}

export interface EchoQuote {
  id: string;
  sessionId: string;
  providerQuoteId: string | null;
  routingProvider: RoutingProvider;
  pair: string;
  direction: 'on_ramp' | 'off_ramp';
  deskRate: string;
  feeEchoBps: number;
  feeIntegratorBps: number;
  totalRate: string;
  fiatAmount: string;
  cryptoAmount: string;
  expiresAt: Date;
  status: QuoteStatus;
  createdAt: Date;
  updatedAt: Date;
}

export interface EchoOrder {
  id: string;
  sessionId: string;
  quoteId: string | null;
  providerOrderId: string | null;
  direction: 'on_ramp' | 'off_ramp';
  fiatAmount: string;
  cryptoAmount: string;
  userWalletId: string | null;
  routingProvider: RoutingProvider | null;
  complianceStatus: ComplianceCheckpointStatus | null;
  programmeDepositAddress: string | null;
  status: OrderStatus;
  txHash: string | null;
  filledAt: Date | null;
  settledAt: Date | null;
  failureReason: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface EchoTransfer {
  id: string;
  /** Null for first-party account-scoped platform transfers. */
  sessionId: string | null;
  sourceWalletId: string;
  destinationWalletId: string;
  sourceAccountId: string | null;
  destinationAccountId: string | null;
  asset: string;
  amount: string;
  txHash: string | null;
  status: TransferStatus;
  idempotencyKey: string | null;
  requestFingerprint: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface LedgerEvent {
  id: string;
  sessionId: string | null;
  userId: string | null;
  integratorId: string | null;
  accountId: string | null;
  orderId: string | null;
  transferId: string | null;
  chainTransactionId: string | null;
  walletActionId?: string | null;
  railOrderId?: string | null;
  eventType: LedgerEventType;
  asset: string;
  amount: string;
  /** Exact base units for new chain events; legacy rows leave this null. */
  amountBase: bigint | null;
  amountDecimals: number | null;
  direction: 'in' | 'out' | 'neutral' | null;
  counterparty: string;
  referenceId: string | null;
  txHash: string | null;
  status: 'completed' | 'failed' | 'pending';
  metadata: Record<string, unknown>;
  createdAt: Date;
}

export interface IntegratorAccount {
  id: string;
  name: string;
  apiKeyHash: string;
  apiKeyPrefix: string | null;
  revenueShareBps: number;
  status: IntegratorStatus;
  createdAt: Date;
  updatedAt: Date;
}

export interface EndUser {
  id: string;
  integratorId: string;
  integratorUserId: string;
  status: EndUserStatus;
  createdAt: Date;
  updatedAt: Date;
}

export interface EchoAccount {
  id: string;
  integratorId: string;
  type: AccountType;
  displayName: string;
  ownerUserId: string;
  status: AccountStatus;
  /** Host-supplied on-ramp destination. Parsed on read; never trust the iframe as the only copy. */
  settlement: Record<string, unknown> | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface AccountAccess {
  id: string;
  accountId: string;
  userId: string;
  role: AccountAccessRole;
  status: AccountAccessStatus;
  grantedAt: Date;
  grantedBy: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface AccessibleAccount extends EchoAccount {
  role: AccountAccessRole;
}

export interface UserBankLink {
  id: string;
  userId: string;
  accountId: string;
  provider: BankLinkProvider;
  providerTokenEncrypted: string | null;
  providerItemId: string | null;
  providerAccountId: string | null;
  maskedAccountNumber: string | null;
  institutionName: string | null;
  status: BankLinkStatus;
  linkedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface PaymentAuthorisation {
  id: string;
  orderId: string;
  userId: string;
  bankLinkId: string;
  provider: BankLinkProvider;
  paymentIntentId: string;
  amount: string;
  currency: string;
  status: PaymentAuthorisationStatus;
  authorisedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface WebhookSubscription {
  id: string;
  integratorId: string;
  url: string;
  events: string[];
  secretEncrypted: string | null;
  enabled: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export interface UserWallet {
  id: string;
  userId: string;
  accountId: string;
  address: string;
  chain: string;
  asset: string;
  provider: string | null;
  /** The provider's wallet id — for Privy, the `wallet_id`. */
  externalWalletId: string | null;
  /** The id we assign, letting us address the wallet as `ext_wal_{externalId}`. */
  externalId: string | null;
  /** Privy entity assignment, a hard prerequisite for its fiat rails. */
  entityType: VerificationSubjectType | null;
  entityId: string | null;
  entityAssignedAt: Date | null;
  createdAt: Date;
}

export interface CompliancePackRecord {
  id: string;
  userId: string;
  accountId: string | null;
  pack: Record<string, unknown>;
  version: number;
  createdAt: Date;
}

export interface ComplianceSubmission {
  id: string;
  packId: string;
  userId: string;
  accountId: string | null;
  partner: string;
  externalRef: string | null;
  status: ComplianceSubmissionStatus;
  submittedAt: Date;
  resolvedAt: Date | null;
}

export enum BusinessKybStatus {
  Collecting = 'collecting',
  Submitted = 'submitted',
  Pending = 'pending',
  AwaitingUser = 'awaiting_user',
  OnHold = 'on_hold',
  RetryRequired = 'retry_required',
  SumsubApproved = 'sumsub_approved',
  PartnerReview = 'partner_review',
  Approved = 'approved',
  Rejected = 'rejected',
}

export enum BusinessKybRelationship {
  Representative = 'representative',
  Director = 'director',
  Ubo = 'ubo',
}

export type BusinessKycCountry = 'GBR' | 'USA' | 'IMN';

export interface BusinessKybIntent {
  activity: string;
  intendedUse: string[];
  sourceOfFunds: string;
  expectedVolume: string;
  currencies: string[];
  regions: string[];
}

export interface BusinessKybApplication {
  id: string;
  accountId: string;
  applicantUserId: string;
  legalName: string;
  registrationNumber: string;
  country: BusinessKycCountry;
  applicantRelationship: BusinessKybRelationship;
  identityProvider: string | null;
  providerApplicantId: string | null;
  providerExternalUserId: string;
  providerReviewStatus: string | null;
  providerReviewAnswer: string | null;
  providerReviewRejectType: string | null;
  /** @deprecated Compatibility aliases retained for existing clients. */
  sumsubApplicantId: string | null;
  sumsubExternalUserId: string;
  status: BusinessKybStatus;
  sumsubReviewStatus: string | null;
  sumsubReviewAnswer: string | null;
  sumsubReviewRejectType: string | null;
  partnerStatus: ComplianceSubmissionStatus;
  productIntent: BusinessKybIntent;
  rejectionReason: string | null;
  providerSnapshot: Record<string, unknown>;
  version: number;
  createdAt: Date;
  updatedAt: Date;
}

export interface NamedFiatAccount {
  id: string;
  userId: string;
  accountId: string;
  accountIdentifier: string;
  currency: string;
  provider: string;
  bcbCorrelationId: string;
  status: NamedAccountStatus;
  createdAt: Date;
  updatedAt: Date;
}

export interface IdempotencyRecord {
  key: string;
  method: string;
  path: string;
  requestHash: string | null;
  responseStatus: number;
  responseBody: unknown;
  createdAt: Date;
  expiresAt: Date;
}

export type AuditActorType = 'system' | 'admin' | 'integrator' | 'user' | 'webhook';

export interface AuditLog {
  id: string;
  actorType: AuditActorType;
  actorId: string | null;
  action: string;
  resourceType: string;
  resourceId: string | null;
  changes: Record<string, unknown>;
  ipAddress: string | null;
  createdAt: Date;
}

// ─── Rail model (provider-neutral money movement) ────────────────────────────

/**
 * Every amount below is a {@link Money}, never a `number` or a bare string.
 * The database stores integer base units in `NUMERIC(78,0)` alongside an
 * explicit decimals column, and the mappers fold the pair into one value, so
 * there is no point in the stack where an amount can lose precision (rule 8).
 */

/** Status of one provider capability for one account. */
export enum ProviderConnectionStatus {
  Pending = 'pending',
  Active = 'active',
  Suspended = 'suspended',
  Failed = 'failed',
  Disconnected = 'disconnected',
}

export enum RailQuoteStatus {
  Active = 'active',
  Accepted = 'accepted',
  Expired = 'expired',
  /** Replaced by a newer quote before the client confirmed. */
  Superseded = 'superseded',
}

export enum ChainTransactionStatus {
  Pending = 'pending',
  Confirmed = 'confirmed',
  /** Mined, but the transfer itself reverted. */
  Reverted = 'reverted',
  /** Dropped or replaced by a higher-fee transaction on the same nonce. */
  Replaced = 'replaced',
  /** Never appeared before the window closed; needs human reconciliation. */
  Abandoned = 'abandoned',
}

export enum FiatAccountStatus {
  Pending = 'pending',
  Active = 'active',
  Failed = 'failed',
  Closed = 'closed',
}

export enum EarnPositionStatus {
  Active = 'active',
  Closed = 'closed',
}

/** Wallet operations that are not a fiat corridor movement. */
export enum WalletActionKind {
  Transfer = 'transfer',
  Swap = 'swap',
  FiatPayout = 'fiat_payout',
  /** Inbound VBAN / named-account deposit; amount arrives via webhook. */
  FiatDeposit = 'fiat_deposit',
  EarnDeposit = 'earn_deposit',
  EarnWithdraw = 'earn_withdraw',
  IncentiveClaim = 'incentive_claim',
}

/** Providers permitted to write to `webhook_inbox`. */
export enum WebhookSource {
  Sumsub = 'sumsub',
  Lydiam = 'lydiam',
  Bcb = 'bcb',
  Plaid = 'plaid',
  Privy = 'privy',
  Honeycoin = 'honeycoin',
  Avenia = 'avenia',
  Onmeta = 'onmeta',
}

export interface ProviderConnection {
  id: string;
  accountId: string;
  provider: string;
  capability: ProviderCapability;
  /** The provider's id for this relationship. An external reference only. */
  externalRef: string | null;
  status: ProviderConnectionStatus;
  verificationStatus: VerificationStatus;
  /** The provider's own status string, kept for support and reconciliation. */
  providerStatus: string | null;
  feeBand: string | null;
  failureReason: string | null;
  metadata: Record<string, unknown>;
  connectedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface PrivyIdentity {
  id: string;
  userId: string;
  privyDid: string;
  privyUserId: string | null;
  kycStatus: VerificationStatus;
  subjectType: VerificationSubjectType;
  /** Privy's granted capabilities, which gate the UI rather than Echo doing so. */
  capabilities: Record<string, unknown>;
  providerSnapshot: Record<string, unknown>;
  kycUpdatedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface RailFeeComponent {
  kind: string;
  amount: Money;
}

export interface RailQuote {
  id: string;
  accountId: string;
  userId: string;
  provider: string;
  direction: MovementDirection;
  corridor: string;
  fiat: Money;
  crypto: Money;
  /** Exact rational, so the quote reproduces and fees can be re-derived. */
  rate: Rate;
  feeTotal: Money;
  feeBreakdown: RailFeeComponent[];
  asset: string;
  chain: string;
  providerQuoteRef: string | null;
  providerSnapshot: Record<string, unknown>;
  status: RailQuoteStatus;
  expiresAt: Date;
  createdAt: Date;
  updatedAt: Date;
}

export interface RailOrder {
  id: string;
  accountId: string;
  userId: string;
  railQuoteId: string | null;
  provider: string;
  direction: MovementDirection;
  corridor: string;
  fiat: Money;
  crypto: Money;
  asset: string;
  chain: string;
  walletId: string | null;
  providerRef: string | null;
  /** Our reference, sent to the provider so a lost create can be resolved. */
  externalReference: string;
  idempotencyKey: string | null;
  fiatDepositAccountId: string | null;
  fiatPayoutAccountId: string | null;
  /** The `PaymentInstruction` the user must act on. */
  instructions: Record<string, unknown>;
  instructionsExpireAt: Date | null;
  status: MovementStatus;
  providerStatus: string | null;
  failureReason: string | null;
  refundTxHash: string | null;
  submittedAt: Date | null;
  confirmedAt: Date | null;
  failedAt: Date | null;
  settlementMode: string | null;
  settlementAddress: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface RailOrderEvent {
  id: string;
  railOrderId: string;
  /** Null only on the row that records creation. */
  fromStatus: MovementStatus | null;
  toStatus: MovementStatus;
  /** A `MovementTransitionReason`; required on every transition (rule 27). */
  reason: string;
  providerStatus: string | null;
  webhookInboxId: string | null;
  metadata: Record<string, unknown>;
  createdAt: Date;
}

export type ChainTransactionDirection = 'in' | 'out';

export interface ChainTransaction {
  id: string;
  accountId: string;
  initiatedBy: string | null;
  /** CAIP-2 chain id. */
  chain: string;
  txHash: string;
  /** Null until we have matched the transfer to a specific log. */
  logIndex: number | null;
  direction: ChainTransactionDirection;
  fromAddress: string;
  toAddress: string;
  tokenAddress: string;
  amount: Money;
  blockNumber: number | null;
  confirmations: number;
  /** Snapshotted at creation so raising the threshold cannot unsettle history. */
  requiredConfirmations: number;
  status: ChainTransactionStatus;
  railOrderId: string | null;
  failureReason: string | null;
  firstSeenAt: Date;
  confirmedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface FiatDepositAccount {
  id: string;
  accountId: string;
  userId: string;
  walletId: string | null;
  provider: string;
  providerRef: string;
  currency: string;
  rail: string;
  destinationAsset: string;
  destinationChain: string;
  /** Masked details that are safe to render. */
  displaySummary: Record<string, unknown>;
  /**
   * Full bank coordinates, still encrypted. Decryption is a deliberate act at
   * the point of display, never a side effect of loading the row.
   */
  detailsEncrypted: string | null;
  /** False for one-time payment instructions, which must not look permanent. */
  reusable: boolean;
  expiresAt: Date | null;
  status: FiatAccountStatus;
  failureReason: string | null;
  metadata: Record<string, unknown>;
  createdAt: Date;
  updatedAt: Date;
}

export interface FiatPayoutAccount {
  id: string;
  accountId: string;
  userId: string;
  provider: string;
  providerRef: string | null;
  rail: string;
  currency: string;
  country: string | null;
  holderName: string | null;
  maskedIdentifier: string;
  detailsEncrypted: string | null;
  verificationStatus: VerificationStatus;
  status: FiatAccountStatus;
  failureReason: string | null;
  metadata: Record<string, unknown>;
  lastUsedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface EarnPosition {
  id: string;
  accountId: string;
  userId: string;
  walletId: string | null;
  provider: string;
  protocol: string;
  vaultRef: string;
  vaultName: string | null;
  chain: string;
  /** Net of withdrawals: what the user put in. */
  principal: Money;
  /** What the provider currently reports the position is worth. */
  balance: Money;
  apyBps: number | null;
  /** An APY without an as-of time reads as a promise, so both travel together. */
  apyObservedAt: Date | null;
  status: EarnPositionStatus;
  providerSnapshot: Record<string, unknown>;
  lastSyncedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface WalletAction {
  id: string;
  accountId: string;
  userId: string;
  walletId: string | null;
  provider: string;
  providerActionId: string | null;
  kind: WalletActionKind;
  chain: string | null;
  amount: Money | null;
  /** Populated for swaps, where two assets are in play. */
  targetAmount: Money | null;
  targetChain: string | null;
  status: MovementStatus;
  providerStatus: string | null;
  txHash: string | null;
  railOrderId: string | null;
  earnPositionId: string | null;
  fiatDepositAccountId?: string | null;
  fiatPayoutAccountId?: string | null;
  idempotencyKey: string | null;
  failureReason: string | null;
  metadata: Record<string, unknown>;
  submittedAt: Date | null;
  confirmedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

// ─── API request/response helpers ────────────────────────────────────────────

export interface ApiError {
  code: string;
  message: string;
  details?: Record<string, unknown>;
}

export interface PaymentAuthorizationSession {
  provider: string;
  sessionUrl: string;
  paymentIntentId: string;
  expiresAt: Date;
}

export type ExecutedBy = 'user' | 'provider';

export interface MoneyMovementAnnotation {
  executedBy: ExecutedBy;
  provider?: string;
}
