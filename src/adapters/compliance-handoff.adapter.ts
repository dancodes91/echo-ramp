import { randomUUID } from 'node:crypto';

import { config } from '../config/index.js';
import { useLydiamLiveHttp } from '../lib/adapter-mode.js';
import {
  AdapterError,
  AnyCompliancePack,
  ComplianceHandoffAdapter,
  ComplianceSubmissionResult,
  isBusinessCompliancePack,
  NOT_IMPLEMENTED,
} from './adapter.types.js';
import { getLydiamHttpClient } from './lydiam/lydiam-http.client.js';
import { mapLydiamSubmissionStatus, toLydiamBusinessCompliancePack, toLydiamCompliancePack } from './lydiam/lydiam-pack.mapper.js';

const submissionStore = new Map<string, ComplianceSubmissionResult>();

/** In-process stub for test/dev when ADAPTER_MODE=stub or creds absent. */
class LydiamComplianceStubAdapter implements ComplianceHandoffAdapter {
  readonly partner = 'lydiam';

  async submitPack(pack: AnyCompliancePack): Promise<ComplianceSubmissionResult> {
    const submissionId = randomUUID();
    const result: ComplianceSubmissionResult = {
      submissionId,
      partner: this.partner,
      externalRef: `lydiam-stub-${submissionId.slice(0, 8)}`,
      status:
        isBusinessCompliancePack(pack) || config.NODE_ENV !== 'test' ? 'pending' : 'approved',
    };
    submissionStore.set(submissionId, result);
    return result;
  }

  async getSubmissionStatus(submissionId: string): Promise<ComplianceSubmissionResult> {
    const stored = submissionStore.get(submissionId);
    if (!stored) {
      throw new AdapterError('Submission not found', this.partner, 'not_found', 404);
    }
    return stored;
  }
}

/** Live HTTP adapter — calls Lydiam programme API when sandbox/live creds configured. */
class LydiamComplianceLiveAdapter implements ComplianceHandoffAdapter {
  readonly partner = 'lydiam';
  private readonly client = getLydiamHttpClient();

  async submitPack(pack: AnyCompliancePack): Promise<ComplianceSubmissionResult> {
    const body = isBusinessCompliancePack(pack)
      ? toLydiamBusinessCompliancePack(pack)
      : toLydiamCompliancePack(pack);
    const response = await this.client.submitCompliancePack(body);

    return {
      submissionId: response.submission_id,
      partner: this.partner,
      externalRef: response.external_ref,
      status: mapLydiamSubmissionStatus(response.status),
    };
  }

  async getSubmissionStatus(submissionId: string): Promise<ComplianceSubmissionResult> {
    const response = await this.client.getComplianceSubmission(submissionId);
    return {
      submissionId: response.submission_id,
      partner: this.partner,
      externalRef: response.external_ref,
      status: mapLydiamSubmissionStatus(response.status),
    };
  }
}

function createComplianceAdapter(): ComplianceHandoffAdapter {
  if (useLydiamLiveHttp()) {
    return new LydiamComplianceLiveAdapter();
  }
  if (config.NODE_ENV === 'test' || config.ADAPTER_MODE === 'stub') {
    return new LydiamComplianceStubAdapter();
  }
  if (!config.LYDIAM_API_BASE_URL) {
    throw new AdapterError(NOT_IMPLEMENTED, 'lydiam', 'missing_base_url');
  }
  return new LydiamComplianceStubAdapter();
}

export class LydiamComplianceAdapter implements ComplianceHandoffAdapter {
  readonly partner = 'lydiam';
  private readonly delegate = createComplianceAdapter();

  async submitPack(pack: AnyCompliancePack): Promise<ComplianceSubmissionResult> {
    return this.delegate.submitPack(pack);
  }

  async getSubmissionStatus(submissionId: string): Promise<ComplianceSubmissionResult> {
    return this.delegate.getSubmissionStatus(submissionId);
  }

  static approveForTest(submissionId: string): void {
    const stored = submissionStore.get(submissionId);
    if (stored) {
      submissionStore.set(submissionId, { ...stored, status: 'approved' });
    }
  }

  static clearTestStore(): void {
    submissionStore.clear();
  }
}

const partnerRegistry = new Map<string, ComplianceHandoffAdapter>([
  ['lydiam', new LydiamComplianceAdapter()],
]);

export function getComplianceHandoffAdapter(partner = 'lydiam'): ComplianceHandoffAdapter {
  const adapter = partnerRegistry.get(partner);
  if (!adapter) {
    throw new AdapterError(`Unknown compliance partner: ${partner}`, 'compliance_handoff');
  }
  return adapter;
}

export function registerCompliancePartner(adapter: ComplianceHandoffAdapter): void {
  partnerRegistry.set(adapter.partner, adapter);
}
