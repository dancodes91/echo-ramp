import { config } from '../config/index.js';
import type {
  AddressScreeningRequest,
  ComplianceScreeningProvider,
  NormalizedScreeningResult,
  ScreeningDecision,
  SubjectScreeningRequest,
} from './contracts/compliance-screening.provider.js';

export interface ScreeningFixture {
  readonly decision: ScreeningDecision;
  readonly reasonCodes?: readonly string[];
}

export interface StubScreeningFixtures {
  readonly subjects: Readonly<Record<string, ScreeningFixture>>;
  readonly addresses: Readonly<Record<string, ScreeningFixture>>;
  readonly defaultSubject: ScreeningFixture;
  readonly defaultAddress: ScreeningFixture;
}

function result(
  fixture: ScreeningFixture,
  reference: string,
): NormalizedScreeningResult {
  const screenedAt = new Date();
  return {
    provider: 'stub',
    decision: fixture.decision,
    providerReference: reference,
    reasonCodes: fixture.reasonCodes ?? [],
    screenedAt,
    expiresAt: new Date(screenedAt.getTime() + config.SCREENING_CURRENT_TTL_MS),
  };
}

export class StubComplianceScreeningProvider implements ComplianceScreeningProvider {
  readonly provider = 'stub' as const;

  constructor(private readonly fixtures: StubScreeningFixtures) {}

  async screenSubject(input: SubjectScreeningRequest): Promise<NormalizedScreeningResult> {
    const key = `${input.subjectType}:${input.internalSubjectId}`;
    return result(
      this.fixtures.subjects[key] ?? this.fixtures.defaultSubject,
      `stub:subject:${input.idempotencyKey}`,
    );
  }

  async screenAddress(input: AddressScreeningRequest): Promise<NormalizedScreeningResult> {
    const key = `${input.chain.toLowerCase()}:${input.address.toLowerCase()}`;
    return result(
      this.fixtures.addresses[key] ?? this.fixtures.defaultAddress,
      `stub:address:${input.idempotencyKey}`,
    );
  }
}

export class UnavailableComplianceScreeningProvider implements ComplianceScreeningProvider {
  readonly provider = 'unavailable' as const;

  async screenSubject(): Promise<NormalizedScreeningResult> {
    throw new Error('compliance_screening_provider_unavailable');
  }

  async screenAddress(): Promise<NormalizedScreeningResult> {
    throw new Error('compliance_screening_provider_unavailable');
  }
}

const deterministicClearFixtures: StubScreeningFixtures = {
  subjects: {},
  addresses: {},
  defaultSubject: { decision: 'clear', reasonCodes: ['stub_fixture_clear'] },
  defaultAddress: { decision: 'clear', reasonCodes: ['stub_fixture_clear'] },
};

const stubProvider = new StubComplianceScreeningProvider(deterministicClearFixtures);
const unavailableProvider = new UnavailableComplianceScreeningProvider();

export function getComplianceScreeningProvider(): ComplianceScreeningProvider {
  // There is intentionally no Sumsub AML implementation: no verified local
  // documentation defines an exact sanctions/address-screening API contract.
  return config.ADAPTER_MODE === 'stub' ? stubProvider : unavailableProvider;
}
