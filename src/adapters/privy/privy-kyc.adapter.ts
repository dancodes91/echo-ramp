/**
 * Privy/Bridge KYC and KYB.
 *
 * Rheza never decides approval. This adapter starts hosted TOS/verification
 * flows and reads back the provider's status plus granted capabilities.
 */
import { z } from 'zod';

import { config } from '../../config/index.js';
import { AdapterError } from '../adapter.types.js';
import type {
  KycProvider,
  StartVerificationInput,
  TermsAcceptanceInput,
  TermsAcceptanceResult,
  VerificationSession,
  VerificationSnapshot,
} from '../contracts/kyc.provider.js';
import type {
  ProviderEvent,
  ProviderRef,
  UnhandledEvent,
  VerificationEvent,
  WebhookRequest,
  WebhookVerification,
} from '../contracts/common.js';
import { isStubMode } from '../../lib/adapter-mode.js';
import { VerificationStatus, VerificationSubjectType } from '../../types/index.js';
import { getPrivyClient, type PrivyClient } from './privy.client.js';
import {
  mapBridgeCapabilities,
  mapBridgeVerificationStatus,
  mapPrivyActionStatus,
  outstandingFromStatus,
} from './privy-kyc-map.js';
import { extractPrivyEventId, verifyPrivyWebhook } from './privy-webhook.js';

const PROVIDER = 'privy' as const;

const endorsementSchema = z.object({
  name: z.string().min(1),
  status: z.string().min(1),
  missing: z.array(z.string()).nullable().optional(),
});

const capabilitiesSchema = z
  .object({
    payin_crypto: z.string().optional(),
    payout_crypto: z.string().optional(),
    payin_fiat: z.string().optional(),
    payout_fiat: z.string().optional(),
  })
  .passthrough();

const tosSchema = z.object({
  status: z.string().min(1),
  link: z.string().optional(),
});

const checkSchema = z.object({
  status: z.string().min(1),
  link: z.string().optional(),
  rejection_reasons: z.array(z.string()).optional(),
});

const statusEntrySchema = z.object({
  provider: z.literal('bridge').optional(),
  environment: z.enum(['production', 'sandbox']).optional(),
  status: z.string().min(1),
  tos: tosSchema.optional(),
  kyc: checkSchema.optional(),
  kyb: checkSchema.optional(),
  endorsements: z.array(endorsementSchema).optional(),
  capabilities: capabilitiesSchema.optional(),
  requirements_due: z.array(z.string()).optional(),
  future_requirements_due: z.array(z.string()).optional(),
});

const tosResponseSchema = z.object({
  provider: z.literal('bridge').optional(),
  environment: z.enum(['production', 'sandbox']).optional(),
  status: z.string().min(1),
  link: z.string().optional(),
});

const statusListSchema = z
  .object({
    kyc_statuses: z.array(statusEntrySchema).optional(),
    kyb_statuses: z.array(statusEntrySchema).optional(),
    next_cursor: z.string().nullable().optional(),
  })
  .passthrough();

const organizationSchema = z.object({
  id: z.string().min(1),
  display_name: z.string().optional(),
});

const webhookBodySchema = z
  .object({
    type: z.string().min(1),
    user_id: z.string().optional(),
    organization_id: z.string().optional(),
    provider: z.string().optional(),
    environment: z.string().optional(),
    data: z.unknown().optional(),
    status: z.string().optional(),
    id: z.string().optional(),
  })
  .passthrough();

type StatusEntry = z.infer<typeof statusEntrySchema>;

interface StubSubject {
  tosAccepted: boolean;
  tosLink: string | null;
  hostedUrl: string | null;
  status: VerificationStatus;
  capabilities: Record<string, string>;
  providerStatus: string;
  outstanding: string[];
  rejectionReason: string | null;
}

const stubSubjects = new Map<string, StubSubject>();

function bridgeEnvironment(): 'sandbox' | 'production' {
  if (config.PRIVY_BRIDGE_ENVIRONMENT) {
    return config.PRIVY_BRIDGE_ENVIRONMENT;
  }
  return config.ADAPTER_MODE === 'live' ? 'production' : 'sandbox';
}

function defaultEndorsements(requested?: readonly string[]): string[] {
  if (requested && requested.length > 0) {
    return [...requested];
  }
  return config.PRIVY_KYC_ENDORSEMENTS.split(',')
    .map((value) => value.trim())
    .filter((value) => value.length > 0);
}

function encodeSubject(id: string): string {
  return encodeURIComponent(id);
}

function pickStatusEntry(payload: z.infer<typeof statusListSchema>, business: boolean): StatusEntry {
  const list = business ? payload.kyb_statuses : payload.kyc_statuses;
  if (!list || list.length === 0) {
    throw new AdapterError('Privy returned no verification status', PROVIDER, 'kyc_status_missing', 502);
  }
  const env = bridgeEnvironment();
  return (
    list.find((row) => row.environment === env) ??
    list.find((row) => row.environment === undefined) ??
    list[0]!
  );
}

function snapshotFromEntry(
  subject: ProviderRef,
  subjectType: VerificationSubjectType,
  entry: StatusEntry,
): VerificationSnapshot {
  const check = subjectType === VerificationSubjectType.Business ? entry.kyb : entry.kyc;
  const providerStatus = check?.status ?? entry.status;
  const outstanding = outstandingFromStatus({
    requirementsDue: entry.requirements_due,
    endorsements: entry.endorsements,
  });
  const rejection = check?.rejection_reasons?.[0] ?? null;
  const status = mapBridgeVerificationStatus(providerStatus);
  return {
    subject,
    subjectType,
    status,
    capabilities: mapBridgeCapabilities(entry.capabilities),
    outstandingRequirements: outstanding,
    rejectionReason: rejection,
    retryable: status === VerificationStatus.Rejected || status === VerificationStatus.Expired,
    expiresAt: null,
    providerStatus,
  };
}

function sessionFromEntry(
  subject: ProviderRef,
  entry: StatusEntry,
  subjectType: VerificationSubjectType,
): VerificationSession {
  const check = subjectType === VerificationSubjectType.Business ? entry.kyb : entry.kyc;
  return {
    subject,
    status: mapBridgeVerificationStatus(check?.status ?? entry.status),
    hostedUrl: check?.link ?? entry.tos?.link ?? null,
    expiresAt: null,
  };
}

function safeJson(rawBody: string): unknown {
  try {
    return JSON.parse(rawBody) as unknown;
  } catch {
    return {};
  }
}

export class PrivyKycAdapter implements KycProvider {
  readonly provider = PROVIDER;

  constructor(
    private readonly client: PrivyClient = getPrivyClient(),
    private readonly stubMode = isStubMode(),
  ) {}

  async acceptTerms(input: TermsAcceptanceInput): Promise<TermsAcceptanceResult> {
    if (this.stubMode) {
      const current = stubSubjects.get(input.subjectId) ?? this.emptyStub();
      current.tosAccepted = true;
      current.tosLink = `https://compliance.stub.bridge.xyz/accept-tos?subject=${encodeSubject(input.subjectId)}`;
      stubSubjects.set(input.subjectId, current);
      return { accepted: true, hostedUrl: current.tosLink, providerStatus: 'approved' };
    }

    const business = input.subjectType === VerificationSubjectType.Business;
    if (business && !input.email) {
      throw new AdapterError(
        'Bridge KYB TOS requires an email so the business can receive information requests',
        PROVIDER,
        'email_required',
        422,
      );
    }
    const path = business
      ? `/organizations/${encodeSubject(input.subjectId)}/kyb/tos`
      : `/users/${encodeSubject(input.subjectId)}/kyc/tos`;
    const body: Record<string, unknown> = {
      provider: 'bridge',
      environment: bridgeEnvironment(),
    };
    if (input.email) {
      body.email = input.email;
    }
    if (business && input.businessName) {
      body.business_name = input.businessName;
    }

    const response = await this.client.request({
      method: 'POST',
      path,
      body,
      idempotencyKey: input.idempotencyKey,
      schema: tosResponseSchema,
    });
    const accepted = mapBridgeVerificationStatus(response.status) === VerificationStatus.Approved;
    return {
      accepted,
      hostedUrl: response.link ?? null,
      providerStatus: response.status,
    };
  }

  async startVerification(input: StartVerificationInput): Promise<VerificationSession> {
    const subject: ProviderRef = { provider: PROVIDER, id: input.subjectId };
    if (this.stubMode) {
      const current = stubSubjects.get(input.subjectId) ?? this.emptyStub();
      current.status = VerificationStatus.Pending;
      current.providerStatus = 'incomplete';
      current.hostedUrl = `https://bridge.stub.withpersona.com/verify?subject=${encodeSubject(input.subjectId)}`;
      current.outstanding = ['government_id_verification'];
      stubSubjects.set(input.subjectId, current);
      return {
        subject,
        status: current.status,
        hostedUrl: current.hostedUrl,
        expiresAt: null,
      };
    }

    const business = input.subjectType === VerificationSubjectType.Business;
    if (business && !input.email) {
      throw new AdapterError(
        'Bridge KYB links require an email so the business can receive information requests',
        PROVIDER,
        'email_required',
        422,
      );
    }
    const path = business
      ? `/organizations/${encodeSubject(input.subjectId)}/kyb/links`
      : `/users/${encodeSubject(input.subjectId)}/kyc/links`;
    const body: Record<string, unknown> = {
      provider: 'bridge',
      environment: bridgeEnvironment(),
      endorsements: defaultEndorsements(input.endorsements),
    };
    if (input.email) {
      body.email = input.email;
    }
    if (input.redirectUrl) {
      body.redirect_uri = input.redirectUrl;
    }
    if (business && input.businessName) {
      body.business_name = input.businessName;
    }

    const entry = await this.client.request({
      method: 'POST',
      path,
      body,
      idempotencyKey: input.idempotencyKey,
      schema: statusEntrySchema,
    });
    return sessionFromEntry(subject, entry, input.subjectType);
  }

  async getVerification(subject: ProviderRef): Promise<VerificationSnapshot> {
    if (subject.provider !== PROVIDER) {
      throw new AdapterError('Privy cannot read another provider’s subject', PROVIDER, 'invalid_reference');
    }
    const stub = stubSubjects.get(subject.id);
    if (this.stubMode) {
      const current = stub ?? this.emptyStub();
      return {
        subject,
        subjectType: subject.id.startsWith('org_') || subject.id.startsWith('stub_org_')
          ? VerificationSubjectType.Business
          : VerificationSubjectType.Individual,
        status: current.status,
        capabilities: mapBridgeCapabilities(current.capabilities),
        outstandingRequirements: current.outstanding,
        rejectionReason: current.rejectionReason,
        retryable: current.status === VerificationStatus.Rejected,
        expiresAt: null,
        providerStatus: current.providerStatus,
      };
    }

    // DID is always a user. Organization ids are not DIDs.
    const isUser = subject.id.startsWith('did:privy:');
    const path = isUser
      ? `/users/${encodeSubject(subject.id)}/kyc`
      : `/organizations/${encodeSubject(subject.id)}/kyb`;
    const payload = await this.client.request({
      method: 'GET',
      path,
      query: { provider: 'bridge' },
      schema: statusListSchema,
    });
    const entry = pickStatusEntry(payload, !isUser);
    return snapshotFromEntry(
      subject,
      isUser ? VerificationSubjectType.Individual : VerificationSubjectType.Business,
      entry,
    );
  }

  async ensureOrganization(input: {
    readonly displayName: string;
    readonly idempotencyKey: string;
  }): Promise<string> {
    if (this.stubMode) {
      return `stub_org_${input.displayName.replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 40)}`;
    }
    if (!config.PRIVY_DEFAULT_KEY_QUORUM_ID) {
      throw new AdapterError(
        'Privy organization creation requires PRIVY_DEFAULT_KEY_QUORUM_ID',
        PROVIDER,
        'organization_setup_required',
        409,
      );
    }
    const created = await this.client.request({
      method: 'POST',
      path: '/organizations',
      body: {
        display_name: input.displayName,
        default_key_quorum_id: config.PRIVY_DEFAULT_KEY_QUORUM_ID,
      },
      idempotencyKey: input.idempotencyKey,
      schema: organizationSchema,
    });
    return created.id;
  }

  verifyWebhook(input: WebhookRequest): WebhookVerification {
    return verifyPrivyWebhook(input);
  }

  parseWebhook(input: WebhookRequest): ProviderEvent {
    const parsed = webhookBodySchema.safeParse(safeJson(input.rawBody));
    if (!parsed.success) {
      return { kind: 'unhandled', eventType: 'invalid_payload' };
    }
    const body = parsed.data;
    const type = body.type;

    if (type === 'user.kyc.updated' || type === 'organization.kyb.updated') {
      return this.parseVerificationEvent(body, type);
    }

    if (
      type.startsWith('wallet.deposit_account.') ||
      type.startsWith('wallet_action.payout.') ||
      type.startsWith('wallet_action.')
    ) {
      const data = (body.data ?? body) as { id?: string; status?: string };
      const mapped = mapPrivyActionStatus(data.status ?? type.split('.').at(-1));
      return {
        kind: 'movement',
        ref: { provider: PROVIDER, id: data.id ?? extractPrivyEventId(input.headers) ?? type },
        externalReference: extractPrivyEventId(input.headers),
        status: mapped.status,
        reason: mapped.reason,
        settledAmount: null,
        txHash: null,
        refundTxHash: null,
        failureReason: null,
      };
    }

    const unhandled: UnhandledEvent = { kind: 'unhandled', eventType: type };
    return unhandled;
  }

  private parseVerificationEvent(
    body: z.infer<typeof webhookBodySchema>,
    type: string,
  ): VerificationEvent {
    const business = type === 'organization.kyb.updated';
    const subjectId = business ? body.organization_id : body.user_id;
    if (!subjectId) {
      return {
        kind: 'verification',
        subject: { provider: PROVIDER, id: 'unknown' },
        subjectType: business ? VerificationSubjectType.Business : VerificationSubjectType.Individual,
        status: VerificationStatus.Pending,
        reason: 'reconciliation',
        capabilities: [],
      };
    }
    const data = statusEntrySchema.safeParse(body.data ?? body);
    const entry = data.success ? data.data : { status: typeof body.status === 'string' ? body.status : 'pending' };
    const snapshot = snapshotFromEntry(
      { provider: PROVIDER, id: subjectId },
      business ? VerificationSubjectType.Business : VerificationSubjectType.Individual,
      entry as StatusEntry,
    );
    return {
      kind: 'verification',
      subject: snapshot.subject,
      subjectType: snapshot.subjectType,
      status: snapshot.status,
      reason:
        snapshot.status === VerificationStatus.Approved
          ? 'provider_approved'
          : snapshot.status === VerificationStatus.Rejected
            ? 'provider_rejected'
            : snapshot.status === VerificationStatus.Expired
              ? 'provider_expired'
              : snapshot.status === VerificationStatus.InReview
                ? 'provider_escalated'
                : 'submitted',
      capabilities: snapshot.capabilities,
      providerStatus: snapshot.providerStatus,
    };
  }

  private emptyStub(): StubSubject {
    return {
      tosAccepted: false,
      tosLink: null,
      hostedUrl: null,
      status: VerificationStatus.NotStarted,
      capabilities: {
        payin_crypto: 'inactive',
        payout_crypto: 'inactive',
        payin_fiat: 'inactive',
        payout_fiat: 'inactive',
      },
      providerStatus: 'not_started',
      outstanding: [],
      rejectionReason: null,
    };
  }
}

let instance: PrivyKycAdapter | null = null;

export function getPrivyKycAdapter(): PrivyKycAdapter {
  if (!instance) {
    instance = new PrivyKycAdapter();
  }
  return instance;
}

export function resetPrivyKycAdapter(): void {
  instance = null;
  stubSubjects.clear();
}

/** Test / webhook helper: write a stub subject's provider-reported state. */
export function stubApplySnapshot(input: {
  readonly subjectId: string;
  readonly status: VerificationStatus;
  readonly providerStatus?: string;
  readonly capabilities?: Record<string, string>;
  readonly outstanding?: readonly string[];
}): void {
  const current = stubSubjects.get(input.subjectId) ?? {
    tosAccepted: true,
    tosLink: null,
    hostedUrl: null,
    status: input.status,
    capabilities: input.capabilities ?? {},
    providerStatus: input.providerStatus ?? input.status,
    outstanding: [...(input.outstanding ?? [])],
    rejectionReason: null,
  };
  current.status = input.status;
  current.providerStatus = input.providerStatus ?? input.status;
  if (input.capabilities) {
    current.capabilities = input.capabilities;
  }
  if (input.outstanding) {
    current.outstanding = [...input.outstanding];
  }
  stubSubjects.set(input.subjectId, current);
}

/** Test-only: advance a stub subject to the provider's approved state. */
export function stubApproveSubject(subjectId: string): void {
  const current = stubSubjects.get(subjectId) ?? {
    tosAccepted: true,
    tosLink: null,
    hostedUrl: null,
    status: VerificationStatus.Approved,
    capabilities: {
      payin_crypto: 'active',
      payout_crypto: 'active',
      payin_fiat: 'active',
      payout_fiat: 'active',
    },
    providerStatus: 'approved',
    outstanding: [],
    rejectionReason: null,
  };
  current.status = VerificationStatus.Approved;
  current.providerStatus = 'approved';
  current.capabilities = {
    payin_crypto: 'active',
    payout_crypto: 'active',
    payin_fiat: 'active',
    payout_fiat: 'active',
  };
  current.outstanding = [];
  stubSubjects.set(subjectId, current);
}
