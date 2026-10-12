import {
  AccountCapability,
  CURRENT_ACCOUNT_ELIGIBILITY_POLICY,
  EligibilityDenialCode,
  evaluateAccountCapabilities,
  type AccountCapabilityDecision,
  type ProviderActionEligibility,
  type SanctionsEligibility,
} from '../domain/account-eligibility.js';
import { AppError } from '../errors/app.error.js';
import { kybPackRepo } from '../db/repositories/kyb-pack.repo.js';
import { privyIdentitiesRepo } from '../db/repositories/privy-identities.repo.js';
import { providerConnectionsRepo } from '../db/repositories/provider-connections.repo.js';
import { privyOrganizationProvisioningRepo } from '../db/repositories/privy-organization-provisioning.repo.js';
import { accountAccessRepo } from '../db/repositories/accounts.repo.js';
import { HUB_OFFERINGS } from '../domain/hub-catalog.js';
import {
  AccountType,
  AccountStatus,
  MovementCapability,
  ProviderCapability,
  ProviderConnectionStatus,
  VerificationStatus,
} from '../types/index.js';
import { accountService } from './account.service.js';
import { identityCaptureService } from './identity-capture.service.js';
import { complianceScreeningService } from './compliance-screening.service.js';
import { isStubMode } from '../lib/adapter-mode.js';

function sanctionsEligibility(
  record: Awaited<ReturnType<typeof complianceScreeningService.getCurrentSubject>>,
): SanctionsEligibility {
  if (!record || record.expiresAt.getTime() <= Date.now() || record.decision === 'error') {
    return 'unknown';
  }
  if (record.decision === 'clear') return 'cleared';
  if (record.decision === 'blocked') return 'blocked';
  return 'pending';
}

export class AccountCapabilityError extends AppError {
  constructor(
    capability: AccountCapability,
    denialCodes: readonly string[],
    details: Record<string, unknown> = {},
  ) {
    const insufficientRole = denialCodes.includes(EligibilityDenialCode.InsufficientRole);
    super(
      insufficientRole ? 'insufficient_account_role' : 'account_capability_denied',
      'This account is not eligible for the requested action',
      insufficientRole ? 403 : 422,
      undefined,
      { capability, denial_codes: denialCodes, ...details },
    );
    this.name = 'AccountCapabilityError';
  }
}

export interface AccountCapabilitiesView {
  readonly account_id: string;
  readonly policy: 'current_eligibility';
  readonly capabilities: Readonly<
    Record<
      AccountCapability,
      {
        readonly allowed: boolean;
        readonly denial_codes: readonly string[];
      }
    >
  >;
  readonly eligibility: {
    readonly personal_verification: VerificationStatus;
    readonly kyb_pack_submitted: boolean;
    readonly sanctions: SanctionsEligibility;
    readonly personal_identity_capture: {
      readonly status: VerificationStatus;
    };
    readonly echo_kyb_pack: {
      readonly status: 'not_required' | 'draft' | 'submitted';
    };
    readonly wallet: {
      readonly allowed: boolean;
      readonly denial_codes: readonly string[];
    };
    readonly privy_business_quorum: {
      readonly status: 'not_required' | 'not_started' | 'pending_quorum' | 'quorum_created' | 'active' | 'failed';
      readonly available_members: number;
      readonly required_members: number;
      readonly authorization_threshold: number;
      readonly denial_codes: readonly string[];
    };
  };
  readonly providers: readonly {
    readonly provider: string;
    readonly display_name: string;
    readonly status: 'not_started' | ProviderConnectionStatus;
    readonly verification_status: VerificationStatus;
    readonly capabilities: readonly {
      readonly capability: ProviderCapability;
      readonly status: 'not_started' | ProviderConnectionStatus;
      readonly verification_status: VerificationStatus;
    }[];
    readonly actions: {
      readonly connect: ReturnType<typeof toApiDecision>;
      readonly fiat_in: ReturnType<typeof toApiDecision> | null;
      readonly fiat_out: ReturnType<typeof toApiDecision> | null;
    };
  }[];
}

function grantedCapabilities(metadata: Record<string, unknown>): MovementCapability[] {
  const granted = metadata.granted;
  if (!Array.isArray(granted)) {
    return [];
  }
  return granted.filter((value): value is MovementCapability =>
    Object.values(MovementCapability).includes(value as MovementCapability),
  );
}

function toProviderEligibility(
  connection: Awaited<ReturnType<typeof providerConnectionsRepo.find>>,
  provider?: string,
  capability?: MovementCapability,
): ProviderActionEligibility | null {
  if (!connection) {
    return null;
  }
  return {
    status: connection.status,
    verificationStatus:
      provider === 'honeycoin'
        ? VerificationStatus.Approved
        : connection.verificationStatus,
    grantedCapabilities:
      provider === 'honeycoin' && capability
        ? [capability]
        : grantedCapabilities(connection.metadata),
  };
}

function toApiDecision(decision: AccountCapabilityDecision) {
  return {
    allowed: decision.allowed,
    denial_codes: decision.denialCodes,
  };
}

export class AccountCapabilityService {
  private async evaluate(input: {
    userId: string;
    accountId: string;
    provider?: string;
    movementCapability?: MovementCapability;
  }) {
    const access = await accountService.requireAccess(input.userId, input.accountId);
    const account = await accountService.requireAccount(input.accountId);
    const [identityCapture, identity, kybPack, providerConnection] = await Promise.all([
      identityCaptureService.findIndividual(input.userId),
      privyIdentitiesRepo.findByUserId(input.userId),
      kybPackRepo.findByAccountId(input.accountId),
      input.provider
        ? providerConnectionsRepo.find(
            input.accountId,
            input.provider,
            input.provider === 'honeycoin' &&
              input.movementCapability === MovementCapability.FiatIn
              ? ProviderCapability.FiatIn
              : input.provider === 'honeycoin' &&
                  input.movementCapability === MovementCapability.FiatOut
                ? ProviderCapability.FiatOut
                : ProviderCapability.Kyc,
          )
        : Promise.resolve(null),
    ]);

    const personalVerification =
      identityCapture?.status === 'approved'
        ? VerificationStatus.Approved
        : identityCapture?.status === 'rejected'
          ? VerificationStatus.Rejected
          : identityCapture
            ? VerificationStatus.Pending
            : identity?.kycStatus ?? VerificationStatus.NotStarted;
    if (personalVerification === VerificationStatus.Approved) {
      try {
        await complianceScreeningService.ensureCurrentSubjectClear({
          subjectType: 'individual',
          internalSubjectId: input.userId,
          identityReference:
            identityCapture?.providerSubjectId ?? identity?.privyDid ?? input.userId,
        });
      } catch {
        // The authoritative decision below remains fail-closed. The capability
        // error is intentionally provider-neutral.
      }
    }
    if (account.type === AccountType.Business && kybPack?.status === 'submitted') {
      try {
        await complianceScreeningService.ensureCurrentSubjectClear({
          subjectType: 'business',
          internalSubjectId: input.accountId,
          identityReference: input.accountId,
        });
      } catch {
        // Persisted non-clear state is evaluated below.
      }
    }
    const [individualScreening, businessScreening] = await Promise.all([
      complianceScreeningService.getCurrentSubject('individual', input.userId),
      account.type === AccountType.Business
        ? complianceScreeningService.getCurrentSubject('business', input.accountId)
        : Promise.resolve(null),
    ]);
    const individualSanctions = sanctionsEligibility(individualScreening);
    const businessSanctions =
      account.type === AccountType.Business
        ? sanctionsEligibility(businessScreening)
        : 'cleared';
    const sanctions: SanctionsEligibility =
      individualSanctions === 'blocked' || businessSanctions === 'blocked'
        ? 'blocked'
        : individualSanctions === 'cleared' && businessSanctions === 'cleared'
          ? 'cleared'
          : individualSanctions === 'pending' || businessSanctions === 'pending'
            ? 'pending'
            : 'unknown';
    const eligibilityInput = {
      accountType: account.type,
      accountStatus: account.status,
      role: access.role,
      suspended: account.status === AccountStatus.Suspended,
      personalVerification,
      kybPackSubmitted: kybPack?.status === 'submitted',
      sanctions,
      fiatInProvider: toProviderEligibility(
        providerConnection,
        input.provider,
        MovementCapability.FiatIn,
      ),
      fiatOutProvider: toProviderEligibility(
        providerConnection,
        input.provider,
        MovementCapability.FiatOut,
      ),
    } as const;
    const matrix = evaluateAccountCapabilities(
      eligibilityInput,
      CURRENT_ACCOUNT_ELIGIBILITY_POLICY,
    );
    return {
      account,
      matrix,
      providerEligibility: toProviderEligibility(
        providerConnection,
        input.provider,
        input.movementCapability,
      ),
      personalVerification,
      kybPack,
      sanctions,
      eligibilityInput,
    };
  }

  async assertAllowed(input: {
    userId: string;
    accountId: string;
    capability: AccountCapability;
    provider?: string;
  }): Promise<void> {
    const result = await this.evaluate(input);
    const decision = result.matrix[input.capability];
    if (!decision.allowed) {
      throw new AccountCapabilityError(input.capability, decision.denialCodes, {
        account_id: input.accountId,
        provider: input.provider ?? null,
      });
    }
  }

  async assertProviderMovement(input: {
    userId: string;
    accountId: string;
    provider: string;
    capability: MovementCapability;
  }): Promise<void> {
    const capability =
      input.capability === MovementCapability.FiatIn
        ? AccountCapability.FiatIn
        : input.capability === MovementCapability.FiatOut
          ? AccountCapability.FiatOut
          : AccountCapability.WalletTransfer;
    const result = await this.evaluate({ ...input, movementCapability: input.capability });
    // Stub mode is an explicit deterministic provider fixture. It still
    // enforces Rheza's account, identity, pack and sanctions policy, but does
    // not pretend a fixture has issued a real provider approval.
    const denialCodes = [
      ...(isStubMode()
        ? result.matrix[AccountCapability.WalletTransfer].denialCodes
        : result.matrix[capability].denialCodes),
    ];
    if (isStubMode() && input.provider === 'honeycoin' && !result.providerEligibility) {
      denialCodes.push(EligibilityDenialCode.ProviderConnectionRequired);
    }
    if (
      !isStubMode() &&
      (input.capability === MovementCapability.CryptoIn ||
        input.capability === MovementCapability.CryptoOut)
    ) {
      const provider = result.providerEligibility;
      if (!provider) denialCodes.push(EligibilityDenialCode.ProviderConnectionRequired);
      else {
        if (provider.status !== 'active') {
          denialCodes.push(EligibilityDenialCode.ProviderConnectionInactive);
        }
        if (provider.verificationStatus !== VerificationStatus.Approved) {
          denialCodes.push(EligibilityDenialCode.ProviderVerificationRequired);
        }
        if (!provider.grantedCapabilities.includes(input.capability)) {
          denialCodes.push(EligibilityDenialCode.ProviderCapabilityMissing);
        }
      }
    }
    if (denialCodes.length > 0) {
      throw new AccountCapabilityError(capability, denialCodes, {
        account_id: input.accountId,
        provider: input.provider,
        movement_capability: input.capability,
      });
    }
  }

  async getForActor(input: {
    userId: string;
    accountId: string;
  }): Promise<AccountCapabilitiesView> {
    const result = await this.evaluate(input);
    const [connections, quorum, administrators] = await Promise.all([
      providerConnectionsRepo.listByAccountId(input.accountId),
      result.account.type === AccountType.Business
        ? privyOrganizationProvisioningRepo.find(input.accountId)
        : Promise.resolve(null),
      result.account.type === AccountType.Business
        ? accountAccessRepo.listActivePrivyAdministrators(input.accountId)
        : Promise.resolve([]),
    ]);
    const fiatOfferings = HUB_OFFERINGS.filter(
      (offering) =>
        offering.capability === ProviderCapability.FiatIn ||
        offering.capability === ProviderCapability.FiatOut,
    );
    const providerNames = [...new Set(fiatOfferings.map((offering) => offering.provider))];
    const providers = await Promise.all(
      providerNames.map(async (provider) => {
        const kycConnection =
          connections.find(
            (connection) =>
              connection.provider === provider &&
              connection.capability === ProviderCapability.Kyc,
          ) ?? null;
        const fiatInConnection =
          connections.find(
            (connection) =>
              connection.provider === provider &&
              connection.capability === ProviderCapability.FiatIn,
          ) ?? kycConnection;
        const fiatOutConnection =
          connections.find(
            (connection) =>
              connection.provider === provider &&
              connection.capability === ProviderCapability.FiatOut,
          ) ?? kycConnection;
        const providerMatrix = evaluateAccountCapabilities(
          {
            ...result.eligibilityInput,
            fiatInProvider: toProviderEligibility(
              fiatInConnection,
              provider,
              MovementCapability.FiatIn,
            ),
            fiatOutProvider: toProviderEligibility(
              fiatOutConnection,
              provider,
              MovementCapability.FiatOut,
            ),
          },
          CURRENT_ACCOUNT_ELIGIBILITY_POLICY,
        );
        const offerings = HUB_OFFERINGS.filter(
          (offering) =>
            offering.provider === provider &&
            (offering.capability === ProviderCapability.Kyc ||
              offering.capability === ProviderCapability.FiatIn ||
              offering.capability === ProviderCapability.FiatOut),
        );
        const rows = connections.filter((row) => row.provider === provider);
        const status =
          rows.find((row) => row.status === ProviderConnectionStatus.Active)?.status ??
          rows[0]?.status ??
          'not_started';
        const verificationStatus =
          provider === 'honeycoin' && rows.length > 0
            ? VerificationStatus.Approved
            : rows.find((row) => row.verificationStatus === VerificationStatus.Approved)
                ?.verificationStatus ??
              rows[0]?.verificationStatus ??
              VerificationStatus.NotStarted;
        return {
          provider,
          display_name: offerings[0]?.displayName ?? provider,
          status,
          verification_status: verificationStatus,
          capabilities: offerings.map((offering) => {
            const row = rows.find((candidate) => candidate.capability === offering.capability);
            return {
              capability: offering.capability,
              status: row?.status ?? ('not_started' as const),
              verification_status:
                provider === 'honeycoin' && row
                  ? VerificationStatus.Approved
                  : row?.verificationStatus ?? VerificationStatus.NotStarted,
            };
          }),
          actions: {
            connect: toApiDecision(result.matrix[AccountCapability.SetupFiatProvider]),
            fiat_in: offerings.some(
              (offering) => offering.capability === ProviderCapability.FiatIn,
            )
              ? toApiDecision(providerMatrix[AccountCapability.FiatIn])
              : null,
            fiat_out: offerings.some(
              (offering) => offering.capability === ProviderCapability.FiatOut,
            )
              ? toApiDecision(providerMatrix[AccountCapability.FiatOut])
              : null,
          },
        };
      }),
    );
    const walletDecision = toApiDecision(result.matrix[AccountCapability.WalletTransfer]);
    const quorumStatus =
      result.account.type !== AccountType.Business
        ? 'not_required'
        : quorum?.status ?? 'not_started';
    const quorumDenials =
      result.account.type === AccountType.Business && quorumStatus !== 'active'
        ? ['organization_quorum_setup_required']
        : [];

    return {
      account_id: result.account.id,
      policy: 'current_eligibility',
      capabilities: Object.fromEntries(
        Object.entries(result.matrix).map(([capability, decision]) => [
          capability,
          toApiDecision(decision),
        ]),
      ) as AccountCapabilitiesView['capabilities'],
      eligibility: {
        personal_verification: result.personalVerification,
        kyb_pack_submitted: result.kybPack?.status === 'submitted',
        sanctions: result.sanctions,
        personal_identity_capture: {
          status: result.personalVerification,
        },
        echo_kyb_pack: {
          status:
            result.account.type !== AccountType.Business
              ? 'not_required'
              : result.kybPack?.status === 'submitted'
                ? 'submitted'
                : 'draft',
        },
        wallet: walletDecision,
        privy_business_quorum: {
          status: quorumStatus,
          available_members: administrators.length,
          required_members: result.account.type === AccountType.Business ? 2 : 0,
          authorization_threshold:
            result.account.type === AccountType.Business
              ? quorum?.authorizationThreshold ?? 2
              : 0,
          denial_codes: quorumDenials,
        },
      },
      providers,
    };
  }
}

export const accountCapabilityService = new AccountCapabilityService();
