/**
 * Payout destinations: the bank, mobile money or UPI account a user cashes out
 * to. Registered once with the provider, then referenced by id.
 *
 * Account numbers are the provider's to hold. Echo keeps the reference and a
 * mask for display, never full credentials.
 */
import type { IdempotentRequest, ProviderId, ProviderRef } from './common.js';

/** The rail a destination settles on, which decides the required fields. */
export type BankAccountRail =
  | 'us_ach'
  | 'us_wire'
  | 'sepa'
  | 'gbp_faster_payments'
  | 'swift'
  | 'pix'
  | 'upi'
  | 'india_imps'
  | 'mobile_money'
  | 'local_bank';

export interface BankAccountInput extends IdempotentRequest {
  readonly subject: ProviderRef;
  readonly rail: BankAccountRail;
  readonly currency: string;
  /** ISO 3166-1 alpha-3 of the receiving institution. */
  readonly countryCode: string;
  readonly accountHolderName: string;
  /**
   * Rail-specific identifiers, passed straight through to the provider and
   * never persisted by Rheza in full.
   */
  readonly details: Readonly<Record<string, string>>;
}

export interface BankAccount {
  readonly ref: ProviderRef;
  readonly subject: ProviderRef;
  readonly rail: BankAccountRail;
  readonly currency: string;
  readonly countryCode: string;
  readonly accountHolderName: string;
  /** Last few digits only, for display. */
  readonly maskedIdentifier: string;
  readonly institutionName: string | null;
  readonly createdAt: Date;
}

/** Provider confirmation that an account exists and whose name is on it. */
export interface ResolvedBankAccount {
  readonly accountHolderName: string;
  readonly institutionName: string | null;
}

export interface BankAccountProvider {
  readonly provider: ProviderId;

  registerAccount(input: BankAccountInput): Promise<BankAccount>;

  listAccounts(subject: ProviderRef): Promise<readonly BankAccount[]>;

  getAccount(ref: ProviderRef): Promise<BankAccount | null>;

  removeAccount?(ref: ProviderRef): Promise<void>;

  /**
   * Name-check a destination before any money is committed, where the provider
   * offers it. Catches mistyped account numbers while they are still cheap.
   */
  resolveAccount?(input: {
    readonly rail: BankAccountRail;
    readonly countryCode: string;
    readonly details: Readonly<Record<string, string>>;
  }): Promise<ResolvedBankAccount | null>;
}
