import { createHash, randomBytes } from 'node:crypto';

import { query } from '../client.js';

export type WorkspaceStatus = 'pending' | 'active' | 'declined' | 'closed';
export type WorkspaceRole = 'admin' | 'member';
export type TradeAccess = 'view_message' | 'view_message_attach';

export type WorkspaceRecord = {
  id: string;
  integratorId: string;
  initiatorAccountId: string;
  counterpartyAccountId: string | null;
  status: WorkspaceStatus;
};

export type WorkspaceMemberRecord = {
  id: string;
  workspaceId: string;
  userId: string;
  accountId: string | null;
  role: WorkspaceRole;
  status: string;
};

export type InvitationRecord = {
  id: string;
  workspaceId: string;
  email: string | null;
  targetAccountId: string | null;
  tokenHash: string;
  status: string;
  purpose: 'counterparty' | 'member';
  acceptedByUserId: string | null;
  expiresAt: Date;
};

export type TradeRecord = {
  id: string;
  workspaceId: string;
  importerAccountId: string;
  exporterAccountId: string;
  reference: string;
  goods: string;
  usdCents: string;
  commercialPhase: string;
  escrowStatus: string;
  reviewerName: string;
  fundingDeadline: string | null;
  performanceDeadline: string | null;
  fundedCents: string;
  confirmedFundedCents: string;
  effectiveTermsVersionId: string | null;
  freezeLiftImporterAt: string | null;
  freezeLiftExporterAt: string | null;
  frozenAt: string | null;
  arbitratorUserId: string | null;
};

export type TermsVersionRecord = {
  id: string;
  tradeId: string;
  version: number;
  note: string;
  body: Record<string, unknown>;
  bodySha256: string | null;
  importerSignedAt: string | null;
  exporterSignedAt: string | null;
  importerSignedBy: string | null;
  exporterSignedBy: string | null;
  lockedAt: string | null;
};

function iso(value: unknown): string | null {
  return value ? new Date(String(value)).toISOString() : null;
}

function mapTerms(row: Record<string, unknown>): TermsVersionRecord {
  return {
    id: String(row.id),
    tradeId: String(row.trade_id),
    version: Number(row.version),
    note: String(row.note ?? ''),
    body: row.body as Record<string, unknown>,
    bodySha256: row.body_sha256 ? String(row.body_sha256) : null,
    importerSignedAt: iso(row.importer_signed_at),
    exporterSignedAt: iso(row.exporter_signed_at),
    importerSignedBy: row.importer_signed_by ? String(row.importer_signed_by) : null,
    exporterSignedBy: row.exporter_signed_by ? String(row.exporter_signed_by) : null,
    lockedAt: iso(row.locked_at),
  };
}

export type ParticipantRecord = {
  id: string;
  tradeId: string;
  userId: string | null;
  accountId: string | null;
  email: string | null;
  name: string;
  organization: string;
  access: TradeAccess;
  canSignTerms: boolean;
  canSignSafe: boolean;
};

export type MilestoneRecord = {
  id: string;
  tradeId: string;
  position: number;
  title: string;
  usdCents: string;
  evidenceKind: string;
  disputeWindowDays: number;
  taskStatus: string;
};

export type TradeMessageRecord = {
  id: string;
  tradeId: string;
  authorUserId: string;
  body: string;
  createdAt: Date;
};

export type DocumentStorageStatus = 'metadata_only' | 'pending_upload' | 'stored';

export type TradeDocumentRecord = {
  id: string;
  tradeId: string;
  milestoneId: string | null;
  name: string;
  mediaType: string;
  sizeBytes: number;
  addedByUserId: string;
  storageStatus: DocumentStorageStatus;
  storageProvider: string | null;
  storageKey: string | null;
  sha256: string | null;
  storedAt: string | null;
  createdAt: string;
};

export type PrivateFinanceRecord = {
  id: string;
  tradeId: string;
  accountId: string;
  kind: string;
  payload: Record<string, unknown>;
};

export function newInvitationToken(): { token: string; hash: string } {
  const token = randomBytes(32).toString('base64url');
  return { token, hash: hashInvitationToken(token) };
}

export function hashInvitationToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

function workspace(row: Record<string, unknown>): WorkspaceRecord {
  return {
    id: String(row.id),
    integratorId: String(row.integrator_id),
    initiatorAccountId: String(row.initiator_account_id),
    counterpartyAccountId: row.counterparty_account_id ? String(row.counterparty_account_id) : null,
    status: row.status as WorkspaceStatus,
  };
}

export const workspacesRepo = {
  async insertWorkspace(input: {
    integratorId: string;
    initiatorAccountId: string;
    counterpartyAccountId: string | null;
  }): Promise<WorkspaceRecord> {
    const result = await query(
      `INSERT INTO counterparty_workspaces (integrator_id, initiator_account_id, counterparty_account_id)
       VALUES ($1, $2, $3)
       RETURNING *`,
      [input.integratorId, input.initiatorAccountId, input.counterpartyAccountId],
    );
    return workspace(result.rows[0]);
  },

  async findWorkspace(id: string): Promise<WorkspaceRecord | null> {
    const result = await query('SELECT * FROM counterparty_workspaces WHERE id = $1', [id]);
    return result.rows[0] ? workspace(result.rows[0]) : null;
  },

  async listWorkspacesForUser(userId: string): Promise<WorkspaceRecord[]> {
    const result = await query(
      `SELECT w.*
       FROM counterparty_workspaces w
       INNER JOIN workspace_members m ON m.workspace_id = w.id
       WHERE m.user_id = $1 AND m.status = 'active'
       ORDER BY w.created_at DESC`,
      [userId],
    );
    return result.rows.map(workspace);
  },

  async setWorkspaceStatus(id: string, status: WorkspaceStatus, counterpartyAccountId?: string | null): Promise<void> {
    await query(
      `UPDATE counterparty_workspaces
       SET status = $2,
           counterparty_account_id = COALESCE($3, counterparty_account_id),
           updated_at = NOW()
       WHERE id = $1`,
      [id, status, counterpartyAccountId ?? null],
    );
  },

  async insertMember(input: {
    workspaceId: string;
    userId: string;
    accountId: string | null;
    role: WorkspaceRole;
  }): Promise<void> {
    await query(
      `INSERT INTO workspace_members (workspace_id, user_id, account_id, role)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (workspace_id, user_id) DO UPDATE
       SET status = 'active', account_id = COALESCE(EXCLUDED.account_id, workspace_members.account_id), role = EXCLUDED.role`,
      [input.workspaceId, input.userId, input.accountId, input.role],
    );
  },

  async listMembers(workspaceId: string): Promise<WorkspaceMemberRecord[]> {
    const result = await query(
      `SELECT * FROM workspace_members WHERE workspace_id = $1 AND status = 'active' ORDER BY created_at ASC`,
      [workspaceId],
    );
    return result.rows.map((row) => ({
      id: String(row.id),
      workspaceId: String(row.workspace_id),
      userId: String(row.user_id),
      accountId: row.account_id ? String(row.account_id) : null,
      role: row.role as WorkspaceRole,
      status: String(row.status),
    }));
  },

  async listInvitations(workspaceId: string): Promise<InvitationRecord[]> {
    const result = await query(
      `SELECT * FROM workspace_invitations WHERE workspace_id = $1 ORDER BY created_at DESC`,
      [workspaceId],
    );
    return result.rows.map((row) => mapInvitation(row));
  },

  async findMember(workspaceId: string, userId: string): Promise<WorkspaceMemberRecord | null> {
    const result = await query(
      `SELECT * FROM workspace_members WHERE workspace_id = $1 AND user_id = $2 AND status = 'active'`,
      [workspaceId, userId],
    );
    const row = result.rows[0];
    if (!row) return null;
    return {
      id: String(row.id),
      workspaceId: String(row.workspace_id),
      userId: String(row.user_id),
      accountId: row.account_id ? String(row.account_id) : null,
      role: row.role as WorkspaceRole,
      status: String(row.status),
    };
  },

  async insertInvitation(input: {
    workspaceId: string;
    email: string | null;
    targetAccountId: string | null;
    tokenHash: string;
    expiresAt: Date;
    purpose: 'counterparty' | 'member';
  }): Promise<InvitationRecord> {
    const result = await query(
      `INSERT INTO workspace_invitations (workspace_id, email, target_account_id, token_hash, expires_at, purpose)
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING *`,
      [input.workspaceId, input.email, input.targetAccountId, input.tokenHash, input.expiresAt, input.purpose],
    );
    return mapInvitation(result.rows[0]);
  },

  async findInvitationById(workspaceId: string, invitationId: string): Promise<InvitationRecord | null> {
    const result = await query(
      'SELECT * FROM workspace_invitations WHERE workspace_id = $1 AND id = $2',
      [workspaceId, invitationId],
    );
    return result.rows[0] ? mapInvitation(result.rows[0]) : null;
  },

  async findAcceptedCounterpartyInvitation(workspaceId: string, userId: string): Promise<InvitationRecord | null> {
    const result = await query(
      `SELECT * FROM workspace_invitations
       WHERE workspace_id = $1 AND accepted_by_user_id = $2 AND purpose = 'counterparty' AND status = 'accepted'
       ORDER BY created_at DESC
       LIMIT 1`,
      [workspaceId, userId],
    );
    return result.rows[0] ? mapInvitation(result.rows[0]) : null;
  },

  async findInvitationByHash(tokenHash: string): Promise<InvitationRecord | null> {
    const result = await query('SELECT * FROM workspace_invitations WHERE token_hash = $1', [tokenHash]);
    return result.rows[0] ? mapInvitation(result.rows[0]) : null;
  },

  async setInvitationStatus(id: string, status: string, acceptedByUserId?: string | null): Promise<void> {
    await query(
      `UPDATE workspace_invitations
       SET status = $2, accepted_by_user_id = COALESCE($3, accepted_by_user_id)
       WHERE id = $1`,
      [id, status, acceptedByUserId ?? null],
    );
  },

  async insertWorkspaceMessage(workspaceId: string, authorUserId: string, body: string): Promise<void> {
    await query(
      `INSERT INTO workspace_messages (workspace_id, author_user_id, body) VALUES ($1, $2, $3)`,
      [workspaceId, authorUserId, body],
    );
  },

  async listWorkspaceMessages(
    workspaceId: string,
  ): Promise<{ id: string; body: string; authorUserId: string; createdAt: string }[]> {
    const result = await query(
      `SELECT id, body, author_user_id, created_at FROM workspace_messages WHERE workspace_id = $1 ORDER BY created_at ASC`,
      [workspaceId],
    );
    return result.rows.map((row) => ({
      id: String(row.id),
      body: String(row.body),
      authorUserId: String(row.author_user_id),
      createdAt: new Date(String(row.created_at)).toISOString(),
    }));
  },

  async insertTrade(input: {
    workspaceId: string;
    importerAccountId: string;
    exporterAccountId: string;
    reference: string;
    goods: string;
    usdCents: string;
    reviewerName: string;
    fundingDeadline: string | null;
    performanceDeadline: string | null;
    createdBy: string;
  }): Promise<TradeRecord> {
    const result = await query(
      `INSERT INTO trades (
         workspace_id, importer_account_id, exporter_account_id, reference, goods, usd_cents,
         reviewer_name, funding_deadline, performance_deadline, created_by
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
       RETURNING *`,
      [
        input.workspaceId,
        input.importerAccountId,
        input.exporterAccountId,
        input.reference,
        input.goods,
        input.usdCents,
        input.reviewerName,
        input.fundingDeadline,
        input.performanceDeadline,
        input.createdBy,
      ],
    );
    return mapTrade(result.rows[0]);
  },

  async signCurrentTerms(
    tradeId: string,
    side: 'importer' | 'exporter',
    signedAt: Date,
  ): Promise<{ importerSignedAt: Date | null; exporterSignedAt: Date | null }> {
    const column = side === 'importer' ? 'importer_signed_at' : 'exporter_signed_at';
    const result = await query(
      `UPDATE trade_terms_versions
       SET ${column} = COALESCE(${column}, $2)
       WHERE trade_id = $1
         AND version = (SELECT MAX(version) FROM trade_terms_versions WHERE trade_id = $1)
       RETURNING importer_signed_at, exporter_signed_at`,
      [tradeId, signedAt],
    );
    const row = result.rows[0];
    return {
      importerSignedAt: row?.importer_signed_at ? new Date(String(row.importer_signed_at)) : null,
      exporterSignedAt: row?.exporter_signed_at ? new Date(String(row.exporter_signed_at)) : null,
    };
  },

  async clearFrozenAt(tradeId: string): Promise<void> {
    await query('UPDATE trades SET frozen_at = NULL, updated_at = NOW() WHERE id = $1', [tradeId]);
  },

  async setTradePhase(tradeId: string, commercialPhase: string, escrowStatus: string): Promise<void> {
    await query(
      `UPDATE trades
       SET commercial_phase = $2, escrow_status = $3, updated_at = NOW()
       WHERE id = $1`,
      [tradeId, commercialPhase, escrowStatus],
    );
  },

  async latestTerms(tradeId: string): Promise<{ importerSignedAt: string | null; exporterSignedAt: string | null }> {
    const result = await query(
      `SELECT importer_signed_at, exporter_signed_at
       FROM trade_terms_versions
       WHERE trade_id = $1
       ORDER BY version DESC
       LIMIT 1`,
      [tradeId],
    );
    const row = result.rows[0];
    return {
      importerSignedAt: row?.importer_signed_at ? new Date(String(row.importer_signed_at)).toISOString() : null,
      exporterSignedAt: row?.exporter_signed_at ? new Date(String(row.exporter_signed_at)).toISOString() : null,
    };
  },

  async insertTermsVersion(input: {
    tradeId: string;
    accountId: string;
    note: string;
    body: Record<string, unknown>;
    bodySha256: string;
  }): Promise<TermsVersionRecord> {
    const result = await query(
      `INSERT INTO trade_terms_versions (trade_id, version, note, proposed_by_account_id, body, body_sha256)
       VALUES (
         $1,
         COALESCE((SELECT MAX(version) FROM trade_terms_versions WHERE trade_id = $1), 0) + 1,
         $2,
         $3,
         $4::jsonb,
         $5
       )
       RETURNING *`,
      [input.tradeId, input.note, input.accountId, JSON.stringify(input.body), input.bodySha256],
    );
    return mapTerms(result.rows[0]);
  },

  async listTerms(tradeId: string): Promise<TermsVersionRecord[]> {
    const result = await query(
      'SELECT * FROM trade_terms_versions WHERE trade_id = $1 ORDER BY version ASC',
      [tradeId],
    );
    return result.rows.map(mapTerms);
  },

  async findTerms(tradeId: string, versionId: string): Promise<TermsVersionRecord | null> {
    const result = await query(
      'SELECT * FROM trade_terms_versions WHERE trade_id = $1 AND id = $2',
      [tradeId, versionId],
    );
    return result.rows[0] ? mapTerms(result.rows[0]) : null;
  },

  async signTermsVersion(input: {
    versionId: string;
    side: 'importer' | 'exporter';
    userId: string;
    signedAt: Date;
  }): Promise<TermsVersionRecord | null> {
    const signedColumn = input.side === 'importer' ? 'importer_signed_at' : 'exporter_signed_at';
    const userColumn = input.side === 'importer' ? 'importer_signed_by' : 'exporter_signed_by';
    const result = await query(
      `UPDATE trade_terms_versions
       SET ${signedColumn} = COALESCE(${signedColumn}, $2),
           ${userColumn} = COALESCE(${userColumn}, $3)
       WHERE id = $1
       RETURNING *`,
      [input.versionId, input.signedAt, input.userId],
    );
    return result.rows[0] ? mapTerms(result.rows[0]) : null;
  },

  async lockTermsVersion(versionId: string, lockedAt: Date): Promise<void> {
    await query(
      `UPDATE trade_terms_versions SET locked_at = COALESCE(locked_at, $2) WHERE id = $1`,
      [versionId, lockedAt],
    );
  },

  async updateOpenTerms(input: {
    tradeId: string;
    goods: string;
    usdCents: string;
    reviewerName: string;
    fundingDeadline: string | null;
    performanceDeadline: string | null;
  }): Promise<void> {
    await query(
      `UPDATE trades
       SET goods = $2,
           usd_cents = $3,
           reviewer_name = $4,
           funding_deadline = $5,
           performance_deadline = $6,
           commercial_phase = 'negotiating',
           escrow_status = 'agreed',
           updated_at = NOW()
       WHERE id = $1
         AND effective_terms_version_id IS NULL`,
      [input.tradeId, input.goods, input.usdCents, input.reviewerName, input.fundingDeadline, input.performanceDeadline],
    );
  },

  async applyEffectiveTerms(input: {
    tradeId: string;
    versionId: string;
    goods: string;
    usdCents: string;
    reviewerName: string;
    fundingDeadline: string | null;
    performanceDeadline: string | null;
    commercialPhase: string;
    escrowStatus: string;
  }): Promise<void> {
    await query(
      `UPDATE trades
       SET goods = $2,
           usd_cents = $3,
           reviewer_name = $4,
           funding_deadline = $5,
           performance_deadline = $6,
           effective_terms_version_id = $7,
           commercial_phase = $8,
           escrow_status = $9,
           updated_at = NOW()
       WHERE id = $1`,
      [
        input.tradeId,
        input.goods,
        input.usdCents,
        input.reviewerName,
        input.fundingDeadline,
        input.performanceDeadline,
        input.versionId,
        input.commercialPhase,
        input.escrowStatus,
      ],
    );
  },

  async replaceMilestones(tradeId: string, milestones: { position: number; title: string; usdCents: string; evidenceKind: string; disputeWindowDays: number }[]): Promise<void> {
    await query('DELETE FROM trade_milestones WHERE trade_id = $1', [tradeId]);
    for (const milestone of milestones) {
      await query(
        `INSERT INTO trade_milestones (trade_id, position, title, usd_cents, evidence_kind, dispute_window_days)
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [tradeId, milestone.position, milestone.title, milestone.usdCents, milestone.evidenceKind, milestone.disputeWindowDays],
      );
    }
  },

  async addFunding(tradeId: string, amountCents: string): Promise<string> {
    const result = await query(
      `UPDATE trades
       SET funded_cents = funded_cents + $2::numeric, updated_at = NOW()
       WHERE id = $1
       RETURNING funded_cents`,
      [tradeId, amountCents],
    );
    return String(result.rows[0].funded_cents);
  },

  async saveTradeSigners(input: {
    tradeId: string;
    termsVersionId: string;
    importerOwner: string;
    exporterOwner: string;
    thirdOwner: string;
  }): Promise<void> {
    await query(
      `INSERT INTO trade_safe_signers (trade_id, terms_version_id, importer_owner, exporter_owner, third_owner)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (trade_id) DO UPDATE
       SET terms_version_id = EXCLUDED.terms_version_id,
           importer_owner = EXCLUDED.importer_owner,
           exporter_owner = EXCLUDED.exporter_owner,
           third_owner = EXCLUDED.third_owner
       WHERE trade_safe_signers.safe_id IS NULL`,
      [input.tradeId, input.termsVersionId, input.importerOwner, input.exporterOwner, input.thirdOwner],
    );
  },

  async findTradeSigners(tradeId: string): Promise<{
    termsVersionId: string;
    safeId: string | null;
    importerOwner: string;
    exporterOwner: string;
    thirdOwner: string;
  } | null> {
    const result = await query('SELECT * FROM trade_safe_signers WHERE trade_id = $1', [tradeId]);
    const row = result.rows[0];
    if (!row) return null;
    return {
      termsVersionId: String(row.terms_version_id),
      safeId: row.safe_id ? String(row.safe_id) : null,
      importerOwner: String(row.importer_owner),
      exporterOwner: String(row.exporter_owner),
      thirdOwner: String(row.third_owner),
    };
  },

  async attachTradeSafe(tradeId: string, safeId: string): Promise<void> {
    await query('UPDATE trade_safe_signers SET safe_id = $2 WHERE trade_id = $1 AND safe_id IS NULL', [tradeId, safeId]);
  },

  async findTrade(id: string): Promise<TradeRecord | null> {
    const result = await query('SELECT * FROM trades WHERE id = $1', [id]);
    return result.rows[0] ? mapTrade(result.rows[0]) : null;
  },

  async listTrades(workspaceId: string): Promise<TradeRecord[]> {
    const result = await query('SELECT * FROM trades WHERE workspace_id = $1 ORDER BY created_at ASC', [workspaceId]);
    return result.rows.map(mapTrade);
  },

  async addConfirmedFunding(tradeId: string, amountCents: string): Promise<string> {
    const result = await query(
      `UPDATE trades
       SET confirmed_funded_cents = confirmed_funded_cents + $2::numeric, updated_at = NOW()
       WHERE id = $1
       RETURNING confirmed_funded_cents::text AS confirmed_funded_cents`,
      [tradeId, amountCents],
    );
    return String(result.rows[0].confirmed_funded_cents).split('.')[0];
  },

  async setMilestoneStatus(tradeId: string, milestoneId: string, taskStatus: string): Promise<void> {
    await query(
      'UPDATE trade_milestones SET task_status = $3 WHERE trade_id = $1 AND id = $2',
      [tradeId, milestoneId, taskStatus],
    );
  },

  async freezeTrade(tradeId: string): Promise<void> {
    await query(
      `UPDATE trades
       SET commercial_phase = 'frozen',
           frozen_at = COALESCE(frozen_at, NOW()),
           freeze_lift_importer_at = NULL,
           freeze_lift_exporter_at = NULL,
           updated_at = NOW()
       WHERE id = $1`,
      [tradeId],
    );
  },

  async recordFreezeLift(tradeId: string, side: 'importer' | 'exporter', at: Date): Promise<void> {
    const column = side === 'importer' ? 'freeze_lift_importer_at' : 'freeze_lift_exporter_at';
    await query(
      `UPDATE trades SET ${column} = COALESCE(${column}, $2), updated_at = NOW() WHERE id = $1`,
      [tradeId, at],
    );
  },

  async authorizeArbitrator(tradeId: string, accountId: string, userId: string): Promise<void> {
    await query(
      `INSERT INTO trade_arbitrator_authorizations (trade_id, account_id, user_id)
       VALUES ($1, $2, $3)
       ON CONFLICT (trade_id, account_id) DO UPDATE SET user_id = EXCLUDED.user_id`,
      [tradeId, accountId, userId],
    );
  },

  async arbitratorAuthorizations(tradeId: string): Promise<{ accountId: string; userId: string }[]> {
    const result = await query(
      'SELECT account_id, user_id FROM trade_arbitrator_authorizations WHERE trade_id = $1',
      [tradeId],
    );
    return result.rows.map((row) => ({ accountId: String(row.account_id), userId: String(row.user_id) }));
  },

  async setArbitrator(tradeId: string, userId: string | null): Promise<void> {
    await query('UPDATE trades SET arbitrator_user_id = $2, updated_at = NOW() WHERE id = $1', [tradeId, userId]);
  },

  async insertMilestone(input: {
    tradeId: string;
    position: number;
    title: string;
    usdCents: string;
    evidenceKind: string;
    disputeWindowDays: number;
  }): Promise<MilestoneRecord> {
    const result = await query(
      `INSERT INTO trade_milestones (trade_id, position, title, usd_cents, evidence_kind, dispute_window_days)
       VALUES ($1,$2,$3,$4,$5,$6)
       RETURNING *`,
      [input.tradeId, input.position, input.title, input.usdCents, input.evidenceKind, input.disputeWindowDays],
    );
    return mapMilestone(result.rows[0]);
  },

  async listMilestones(tradeId: string): Promise<MilestoneRecord[]> {
    const result = await query('SELECT * FROM trade_milestones WHERE trade_id = $1 ORDER BY position ASC', [tradeId]);
    return result.rows.map(mapMilestone);
  },

  async insertParticipant(input: {
    tradeId: string;
    userId: string | null;
    accountId: string | null;
    email: string | null;
    name: string;
    organization: string;
    access: TradeAccess;
    canSignTerms: boolean;
    canSignSafe: boolean;
  }): Promise<ParticipantRecord> {
    const result = await query(
      `INSERT INTO trade_participants (
         trade_id, user_id, account_id, email, name, organization, access, can_sign_terms, can_sign_safe
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
       RETURNING *`,
      [
        input.tradeId,
        input.userId,
        input.accountId,
        input.email,
        input.name,
        input.organization,
        input.access,
        input.canSignTerms,
        input.canSignSafe,
      ],
    );
    return mapParticipant(result.rows[0]);
  },

  async listParticipants(tradeId: string): Promise<ParticipantRecord[]> {
    const result = await query('SELECT * FROM trade_participants WHERE trade_id = $1 ORDER BY created_at ASC', [tradeId]);
    return result.rows.map(mapParticipant);
  },

  async findParticipantByUser(tradeId: string, userId: string): Promise<ParticipantRecord | null> {
    const result = await query('SELECT * FROM trade_participants WHERE trade_id = $1 AND user_id = $2', [tradeId, userId]);
    return result.rows[0] ? mapParticipant(result.rows[0]) : null;
  },

  async insertTradeMessage(tradeId: string, authorUserId: string, body: string): Promise<TradeMessageRecord> {
    const result = await query(
      `INSERT INTO trade_messages (trade_id, author_user_id, body) VALUES ($1,$2,$3) RETURNING *`,
      [tradeId, authorUserId, body],
    );
    const row = result.rows[0];
    return {
      id: String(row.id),
      tradeId: String(row.trade_id),
      authorUserId: String(row.author_user_id),
      body: String(row.body),
      createdAt: row.created_at as Date,
    };
  },

  async listTradeMessages(tradeId: string): Promise<TradeMessageRecord[]> {
    const result = await query('SELECT * FROM trade_messages WHERE trade_id = $1 ORDER BY created_at ASC', [tradeId]);
    return result.rows.map((row) => ({
      id: String(row.id),
      tradeId: String(row.trade_id),
      authorUserId: String(row.author_user_id),
      body: String(row.body),
      createdAt: row.created_at as Date,
    }));
  },

  async insertDocument(input: {
    tradeId: string;
    milestoneId: string | null;
    name: string;
    mediaType: string;
    sizeBytes: number;
    addedByUserId: string;
  }): Promise<TradeDocumentRecord> {
    const result = await query(
      `INSERT INTO trade_documents (trade_id, milestone_id, name, media_type, size_bytes, added_by_user_id)
       VALUES ($1,$2,$3,$4,$5,$6)
       RETURNING *`,
      [input.tradeId, input.milestoneId, input.name, input.mediaType, input.sizeBytes, input.addedByUserId],
    );
    return mapDocument(result.rows[0]);
  },

  async insertPendingDocument(input: {
    id: string;
    tradeId: string;
    milestoneId: string | null;
    name: string;
    mediaType: string;
    sizeBytes: number;
    addedByUserId: string;
    storageProvider: string;
    storageKey: string;
    sha256: string;
  }): Promise<TradeDocumentRecord> {
    const result = await query(
      `INSERT INTO trade_documents (
         id, trade_id, milestone_id, name, media_type, size_bytes, added_by_user_id,
         storage_status, storage_provider, storage_key, sha256
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,'pending_upload',$8,$9,$10)
       RETURNING *`,
      [
        input.id,
        input.tradeId,
        input.milestoneId,
        input.name,
        input.mediaType,
        input.sizeBytes,
        input.addedByUserId,
        input.storageProvider,
        input.storageKey,
        input.sha256,
      ],
    );
    return mapDocument(result.rows[0]);
  },

  async findDocument(tradeId: string, documentId: string): Promise<TradeDocumentRecord | null> {
    const result = await query('SELECT * FROM trade_documents WHERE trade_id = $1 AND id = $2', [tradeId, documentId]);
    return result.rows[0] ? mapDocument(result.rows[0]) : null;
  },

  /** Compare-and-set so two completion calls record one attachment. */
  async markDocumentStored(documentId: string): Promise<TradeDocumentRecord | null> {
    const result = await query(
      `UPDATE trade_documents
       SET storage_status = 'stored', stored_at = NOW()
       WHERE id = $1 AND storage_status = 'pending_upload'
       RETURNING *`,
      [documentId],
    );
    return result.rows[0] ? mapDocument(result.rows[0]) : null;
  },

  /** An upload that never completed is not part of the shared record. */
  async listDocuments(tradeId: string): Promise<TradeDocumentRecord[]> {
    const result = await query(
      `SELECT * FROM trade_documents
       WHERE trade_id = $1 AND storage_status <> 'pending_upload'
       ORDER BY created_at ASC`,
      [tradeId],
    );
    return result.rows.map(mapDocument);
  },

  async insertActivity(tradeId: string, body: string): Promise<void> {
    await query('INSERT INTO trade_activity (trade_id, body) VALUES ($1, $2)', [tradeId, body]);
  },

  async listActivity(tradeId: string): Promise<{ id: string; body: string; createdAt: string }[]> {
    const result = await query(
      'SELECT id, body, created_at FROM trade_activity WHERE trade_id = $1 ORDER BY created_at ASC',
      [tradeId],
    );
    return result.rows.map((row) => ({
      id: String(row.id),
      body: String(row.body),
      createdAt: row.created_at instanceof Date ? row.created_at.toISOString() : new Date(String(row.created_at)).toISOString(),
    }));
  },

  async insertPrivateFinance(input: {
    tradeId: string;
    accountId: string;
    kind: 'bridge' | 'factoring';
    payload: Record<string, unknown>;
  }): Promise<void> {
    await query(
      `INSERT INTO trade_private_finance (trade_id, account_id, finance_kind, payload)
       VALUES ($1, $2, $3, $4::jsonb)
       ON CONFLICT (trade_id, account_id) DO UPDATE SET finance_kind = EXCLUDED.finance_kind, payload = EXCLUDED.payload`,
      [input.tradeId, input.accountId, input.kind, JSON.stringify(input.payload)],
    );
  },

  async listPrivateFinance(tradeId: string): Promise<PrivateFinanceRecord[]> {
    const result = await query('SELECT * FROM trade_private_finance WHERE trade_id = $1', [tradeId]);
    return result.rows.map((row) => ({
      id: String(row.id),
      tradeId: String(row.trade_id),
      accountId: String(row.account_id),
      kind: String(row.finance_kind),
      payload: row.payload as Record<string, unknown>,
    }));
  },
};

function mapInvitation(row: Record<string, unknown>): InvitationRecord {
  return {
    id: String(row.id),
    workspaceId: String(row.workspace_id),
    email: row.email ? String(row.email) : null,
    targetAccountId: row.target_account_id ? String(row.target_account_id) : null,
    tokenHash: String(row.token_hash),
    status: String(row.status),
    purpose: row.purpose === 'counterparty' ? 'counterparty' : 'member',
    acceptedByUserId: row.accepted_by_user_id ? String(row.accepted_by_user_id) : null,
    expiresAt: row.expires_at as Date,
  };
}

function mapTrade(row: Record<string, unknown>): TradeRecord {
  return {
    id: String(row.id),
    workspaceId: String(row.workspace_id),
    importerAccountId: String(row.importer_account_id),
    exporterAccountId: String(row.exporter_account_id),
    reference: String(row.reference),
    goods: String(row.goods),
    usdCents: String(row.usd_cents),
    commercialPhase: String(row.commercial_phase),
    escrowStatus: String(row.escrow_status),
    reviewerName: String(row.reviewer_name),
    fundingDeadline: row.funding_deadline ? String(row.funding_deadline).slice(0, 10) : null,
    performanceDeadline: row.performance_deadline ? String(row.performance_deadline).slice(0, 10) : null,
    fundedCents: String(row.funded_cents ?? '0').split('.')[0],
    confirmedFundedCents: String(row.confirmed_funded_cents ?? '0').split('.')[0],
    effectiveTermsVersionId: row.effective_terms_version_id ? String(row.effective_terms_version_id) : null,
    freezeLiftImporterAt: iso(row.freeze_lift_importer_at),
    freezeLiftExporterAt: iso(row.freeze_lift_exporter_at),
    frozenAt: iso(row.frozen_at),
    arbitratorUserId: row.arbitrator_user_id ? String(row.arbitrator_user_id) : null,
  };
}

function mapMilestone(row: Record<string, unknown>): MilestoneRecord {
  return {
    id: String(row.id),
    tradeId: String(row.trade_id),
    position: Number(row.position),
    title: String(row.title),
    usdCents: String(row.usd_cents),
    evidenceKind: String(row.evidence_kind),
    disputeWindowDays: Number(row.dispute_window_days ?? 7),
    taskStatus: String(row.task_status),
  };
}

function mapParticipant(row: Record<string, unknown>): ParticipantRecord {
  return {
    id: String(row.id),
    tradeId: String(row.trade_id),
    userId: row.user_id ? String(row.user_id) : null,
    accountId: row.account_id ? String(row.account_id) : null,
    email: row.email ? String(row.email) : null,
    name: String(row.name),
    organization: String(row.organization),
    access: row.access as TradeAccess,
    canSignTerms: row.can_sign_terms === true,
    canSignSafe: row.can_sign_safe === true,
  };
}

function mapDocument(row: Record<string, unknown>): TradeDocumentRecord {
  return {
    id: String(row.id),
    tradeId: String(row.trade_id),
    milestoneId: row.milestone_id ? String(row.milestone_id) : null,
    name: String(row.name),
    mediaType: String(row.media_type),
    sizeBytes: Number(row.size_bytes),
    addedByUserId: String(row.added_by_user_id),
    storageStatus: (row.storage_status ?? 'metadata_only') as DocumentStorageStatus,
    storageProvider: row.storage_provider ? String(row.storage_provider) : null,
    storageKey: row.storage_key ? String(row.storage_key) : null,
    sha256: row.sha256 ? String(row.sha256) : null,
    storedAt: iso(row.stored_at),
    createdAt: iso(row.created_at) ?? new Date(0).toISOString(),
  };
}
