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
  sessionId: string;
  sourceWalletId: string;
  destinationWalletId: string;
  sourceAccountId: string | null;
  destinationAccountId: string | null;
  asset: string;
  amount: string;
  txHash: string | null;
  status: TransferStatus;
  createdAt: Date;
  updatedAt: Date;
}

export interface LedgerEvent {
  id: string;
  sessionId: string;
  userId: string | null;
  integratorId: string | null;
  accountId: string | null;
  orderId: string | null;
  transferId: string | null;
  eventType: LedgerEventType;
  asset: string;
  amount: string;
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
  externalWalletId: string | null;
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
