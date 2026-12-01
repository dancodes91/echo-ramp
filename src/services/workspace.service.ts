import { AppError } from '../errors/app.error.js';
import { accountsRepo } from '../db/repositories/accounts.repo.js';
import { safesRepo } from '../db/repositories/safes.repo.js';
import {
  hashInvitationToken,
  newInvitationToken,
  workspacesRepo,
  type InvitationRecord,
  type ParticipantRecord,
  type TradeRecord,
  type WorkspaceRecord,
} from '../db/repositories/workspaces.repo.js';
import {
  canAttachTradeDocument,
  canPostTradeMessage,
  canReadTrade,
  canSignTradeTerms,
  canStartTrade,
  financeVisibleToCaller,
  guestGrant,
  sharedPayloadHasPrivateFinance,
  type TradeAccess,
  type WorkspaceRole,
} from '../domain/workspaces.js';
import { fundedEscrow, hashTermsBody, parseTermsBody, tradeSafeSignerSet, type TermsBody } from '../domain/negotiation.js';
import { ownersMatchSigners, openSettlementReservedCents, proposalReservesEscrow, settlementReservationFits } from '../domain/trade-settlement.js';
import { RAMP_PENDING_MESSAGES } from '../domain/trade-ramp.js';
import { tradeEscrowRepo } from '../db/repositories/trade-escrow.repo.js';
import { tradeDirectFundingsRepo } from '../db/repositories/trade-direct-fundings.repo.js';
import { getChain } from '../lib/chains.js';
import { AccountAccessRole, AccountType } from '../types/index.js';
import { accountService } from './account.service.js';
import { businessStandingService } from './business-standing.service.js';
import { invitationEmailService } from './invitation-email.service.js';
import { assertInvitationRecipient } from './invitation-recipient.js';
import { tradeRampService } from './trade-ramp.service.js';

const INVITE_DAYS = 14;

export type SharedTradeResponse = {
  id: string;
  workspace_id: string;
  reference: string;
  goods: string;
  usd_cents: string;
  commercial_phase: string;
  escrow_status: string;
  reviewer_name: string;
  milestones: { id: string; title: string; usd_cents: string; evidence_kind: string; dispute_window_days: number; task_status: string }[];
  messages: { id: string; body: string; author_user_id: string; author_role: 'importer' | 'exporter' | 'guest'; created_at: string }[];
  documents: {
    id: string;
    name: string;
    milestone_id: string | null;
    media_type: string;
    size_bytes: number;
    sha256: string | null;
    stored: boolean;
    added_at: string;
  }[];
  participants: {
    id: string;
    user_id: string | null;
    email: string | null;
    name: string;
    organization: string;
    access: TradeAccess;
  }[];
  activity: { id: string; body: string; created_at: string }[];
  finance: { kind: string; payload: Record<string, unknown> } | null;
  recorded_funding_cents: string;
  confirmed_funded_cents: string;
  escrow_on_chain: boolean;
  your_role: 'importer' | 'exporter' | 'guest';
  importer_name: string;
  importer_verification: 'unverified' | 'kyb_verified';
  importer_financial_access: 'unavailable' | 'eligible';
  exporter_name: string;
  exporter_verification: 'unverified' | 'kyb_verified';
  exporter_financial_access: 'unavailable' | 'eligible';
  frozen_at: string | null;
  freeze_lift_importer_at: string | null;
  freeze_lift_exporter_at: string | null;
  safe: {
    safe_id: string | null;
    address: string | null;
    deployment_status: string | null;
    threshold: number | null;
    owners_match: boolean;
    chain: string | null;
    chain_name: string | null;
    chain_id: number | null;
    signers: { importer: string; exporter: string; third: string };
  } | null;
  direct_fundings: {
    id: string;
    tx_hash: string;
    from_address: string;
    usd_cents: string;
    token_symbol: string;
    status: string;
    confirmations: number;
    failure_reason: string | null;
    escrow_funding: boolean;
    created_at: string;
  }[];
  /** Effective amount less confirmed funding and reports still waiting for their receipt. */
  funding_open_cents: string;
  proposals: {
    id: string;
    safe_id: string;
    kind: string;
    status: string;
    terms_version_id: string | null;
    milestone_id: string | null;
    recipient: string;
    amount_base: string;
    token_symbol: string;
    execution_tx_hash: string | null;
  }[];
  ramp_records: {
    id: string;
    usd_cents: string;
    status: 'unverified';
    verified: false;
    provider_payment: false;
    escrow_funding: false;
    provider: string;
  }[];
  catalogue: import('./trade-schedule.service.js').TradeCatalogueView;
  effective_terms_version_id: string | null;
  terms_versions: {
    id: string;
    version: number;
    note: string;
    body_sha256: string | null;
    body: Record<string, unknown>;
    importer_signed_at: string | null;
    exporter_signed_at: string | null;
    locked_at: string | null;
  }[];
};

function inviteExpiry(): Date {
  return new Date(Date.now() + INVITE_DAYS * 24 * 60 * 60 * 1000);
}

export function invitationState(invitation: InvitationRecord): 'pending' | 'accepted' | 'expired' | 'revoked' | 'declined' {
  if (invitation.status === 'accepted') return 'accepted';
  if (invitation.status === 'revoked') return 'revoked';
  if (invitation.status === 'declined') return 'declined';
  const expiresAt = invitation.expiresAt instanceof Date ? invitation.expiresAt : new Date(invitation.expiresAt);
  if (expiresAt.getTime() < Date.now()) return 'expired';
  return 'pending';
}

function invitationSummary(invitation: InvitationRecord) {
  return {
    id: invitation.id,
    purpose: invitation.purpose,
    email: invitation.email,
    target_account_id: invitation.targetAccountId,
    state: invitationState(invitation),
    expires_at: (invitation.expiresAt instanceof Date ? invitation.expiresAt : new Date(invitation.expiresAt)).toISOString(),
  };
}

async function callerAccountIds(userId: string): Promise<string[]> {
  const accounts = await accountsRepo.listAccessibleByUserId(userId);
  return accounts.map((account) => account.id);
}

async function invitingBusinessName(memberAccountId: string | null, workspaceId: string): Promise<string> {
  const workspace = memberAccountId ? null : await workspacesRepo.findWorkspace(workspaceId);
  const accountId = memberAccountId ?? workspace?.initiatorAccountId ?? null;
  const account = accountId ? await accountsRepo.findById(accountId) : null;
  return account?.displayName ?? 'A business';
}

async function requireBusiness(userId: string, accountId: string, integratorId: string) {
  await accountService.requireAccess(userId, accountId, AccountAccessRole.Admin);
  const account = await accountService.requireIntegratorAccount(integratorId, accountId);
  if (account.type !== AccountType.Business) {
    throw new AppError('business_account_required', 'A workspace is between business accounts', 400);
  }
  return account;
}

export const workspaceService = {
  async createWorkspace(input: {
    userId: string;
    integratorId: string;
    accountId: string;
    counterpartyAccountId?: string | null;
    counterpartyEmail?: string | null;
  }): Promise<{ workspace: WorkspaceRecord; invitationId: string; invitationToken: string | null; emailSent: boolean }> {
    const initiator = await requireBusiness(input.userId, input.accountId, input.integratorId);
    const counterpartyAccountId = input.counterpartyAccountId ?? null;
    const email = input.counterpartyEmail?.trim() || null;
    if (!counterpartyAccountId && !email) {
      throw new AppError('counterparty_required', 'Choose a business or an email', 400);
    }
    if (counterpartyAccountId) {
      const counterparty = await accountService.requireIntegratorAccount(input.integratorId, counterpartyAccountId);
      if (counterparty.type !== AccountType.Business) {
        throw new AppError('business_account_required', 'The counterparty must be a business account', 400);
      }
      if (counterpartyAccountId === input.accountId) {
        throw new AppError('counterparty_required', 'Choose the other business', 400);
      }
    }
    const workspace = await workspacesRepo.insertWorkspace({
      integratorId: input.integratorId,
      initiatorAccountId: input.accountId,
      counterpartyAccountId,
    });
    await workspacesRepo.insertMember({
      workspaceId: workspace.id,
      userId: input.userId,
      accountId: input.accountId,
      role: 'admin',
    });
    const issued = newInvitationToken();
    const invitation = await workspacesRepo.insertInvitation({
      workspaceId: workspace.id,
      email,
      targetAccountId: counterpartyAccountId,
      tokenHash: issued.hash,
      expiresAt: inviteExpiry(),
      purpose: 'counterparty',
    });
    const delivery = await invitationEmailService.send({
      invitationId: invitation.id,
      email: invitation.email,
      token: issued.token,
      purpose: 'counterparty',
      invitingBusinessName: initiator.displayName,
      expiresAt: invitation.expiresAt instanceof Date ? invitation.expiresAt : new Date(invitation.expiresAt),
    });
    return { workspace, invitationId: invitation.id, invitationToken: issued.token, emailSent: delivery.emailSent };
  },

  async invite(input: {
    userId: string;
    workspaceId: string;
    email?: string | null;
    targetAccountId?: string | null;
  }) {
    const member = await this.requireMember(input.userId, input.workspaceId);
    if (member.role !== 'admin') {
      throw new AppError('workspace_access_denied', 'An admin sends the invitation', 403);
    }
    const email = input.email?.trim() || null;
    const targetAccountId = input.targetAccountId ?? null;
    if (!email && !targetAccountId) {
      throw new AppError('counterparty_required', 'Choose a business or an email', 400);
    }
    const issued = newInvitationToken();
    const invitation = await workspacesRepo.insertInvitation({
      workspaceId: input.workspaceId,
      email,
      targetAccountId,
      tokenHash: issued.hash,
      expiresAt: inviteExpiry(),
      purpose: 'member',
    });
    const delivery = await invitationEmailService.send({
      invitationId: invitation.id,
      email: invitation.email,
      token: issued.token,
      purpose: 'member',
      invitingBusinessName: await invitingBusinessName(member.accountId, input.workspaceId),
      expiresAt: invitation.expiresAt instanceof Date ? invitation.expiresAt : new Date(invitation.expiresAt),
    });
    return { invitationId: invitation.id, invitationToken: issued.token, emailSent: delivery.emailSent };
  },

  async listWorkspaces(userId: string): Promise<WorkspaceRecord[]> {
    return workspacesRepo.listWorkspacesForUser(userId);
  },

  async acceptInvitation(input: { userId: string; integratorId: string; token: string; accountId: string | null }) {
    const invitation = await workspacesRepo.findInvitationByHash(hashInvitationToken(input.token));
    if (!invitation || invitationState(invitation) !== 'pending') {
      throw new AppError('invitation_unavailable', 'That invitation is no longer open', 400);
    }
    if (invitation.targetAccountId) {
      await accountService.requireAccess(input.userId, invitation.targetAccountId, AccountAccessRole.Admin);
    }
    if (invitation.email) {
      await assertInvitationRecipient(input.userId, invitation.email);
    }
    let memberAccountId = invitation.targetAccountId;
    if (invitation.purpose === 'counterparty') {
      if (!input.accountId) {
        throw new AppError('business_account_required', 'Choose a business you administer before accepting this invitation', 400);
      }
      await requireBusiness(input.userId, input.accountId, input.integratorId);
      if (invitation.targetAccountId && invitation.targetAccountId !== input.accountId) {
        throw new AppError('business_account_required', 'Accept this invitation with the invited business', 403);
      }
      memberAccountId = input.accountId;
    }
    const workspace = await workspacesRepo.findWorkspace(invitation.workspaceId);
    if (!workspace || workspace.integratorId !== input.integratorId) {
      throw new AppError('workspace_not_found', 'Workspace not found', 404);
    }
    await workspacesRepo.insertMember({
      workspaceId: workspace.id,
      userId: input.userId,
      accountId: memberAccountId,
      role: 'member',
    });
    const counterpartyAccountId = invitation.purpose === 'counterparty' && !workspace.counterpartyAccountId
      ? invitation.targetAccountId
      : null;
    await workspacesRepo.setInvitationStatus(invitation.id, 'accepted', input.userId);
    if (workspace.status === 'pending' || workspace.status === 'active') {
      await workspacesRepo.setWorkspaceStatus(workspace.id, 'active', counterpartyAccountId);
    }
    return workspacesRepo.findWorkspace(workspace.id);
  },

  async previewInvitation(token: string) {
    const invitation = await workspacesRepo.findInvitationByHash(hashInvitationToken(token));
    if (!invitation) {
      throw new AppError('invitation_unavailable', 'That invitation is no longer open', 400);
    }
    const state = invitationState(invitation);
    if (state !== 'pending') {
      return { state };
    }
    const workspace = await workspacesRepo.findWorkspace(invitation.workspaceId);
    const initiator = workspace ? await accountsRepo.findById(workspace.initiatorAccountId) : null;
    return {
      state: 'pending' as const,
      purpose: invitation.purpose,
      expires_at: (invitation.expiresAt instanceof Date ? invitation.expiresAt : new Date(invitation.expiresAt)).toISOString(),
      inviting_business_name: initiator?.displayName ?? 'A business',
    };
  },

  async renewInvitation(input: { userId: string; workspaceId: string; invitationId: string }) {
    const member = await this.requireMember(input.userId, input.workspaceId);
    if (member.role !== 'admin') {
      throw new AppError('workspace_access_denied', 'An admin sends the invitation', 403);
    }
    const invitation = await workspacesRepo.findInvitationById(input.workspaceId, input.invitationId);
    if (!invitation) {
      throw new AppError('invitation_unavailable', 'That invitation is no longer open', 400);
    }
    const state = invitationState(invitation);
    if (state !== 'expired' && state !== 'revoked') {
      throw new AppError('invitation_unavailable', 'Only an expired or withdrawn invitation can be replaced', 400);
    }
    const issued = newInvitationToken();
    const created = await workspacesRepo.insertInvitation({
      workspaceId: invitation.workspaceId,
      email: invitation.email,
      targetAccountId: invitation.targetAccountId,
      tokenHash: issued.hash,
      expiresAt: inviteExpiry(),
      purpose: invitation.purpose,
    });
    const delivery = await invitationEmailService.send({
      invitationId: created.id,
      email: created.email,
      token: issued.token,
      purpose: created.purpose,
      invitingBusinessName: await invitingBusinessName(member.accountId, input.workspaceId),
      expiresAt: created.expiresAt instanceof Date ? created.expiresAt : new Date(created.expiresAt),
    });
    return { invitationId: created.id, invitationToken: issued.token, emailSent: delivery.emailSent };
  },

  async readWorkspace(userId: string, workspaceId: string) {
    const member = await this.requireVisibleMember(userId, workspaceId);
    const workspace = await workspacesRepo.findWorkspace(workspaceId);
    if (!workspace) {
      throw new AppError('workspace_not_found', 'Workspace not found', 404);
    }
    const [initiator, counterparty, members] = await Promise.all([
      accountsRepo.findById(workspace.initiatorAccountId),
      workspace.counterpartyAccountId ? accountsRepo.findById(workspace.counterpartyAccountId) : Promise.resolve(null),
      workspacesRepo.listMembers(workspaceId),
    ]);
    const businessIds = new Set([workspace.initiatorAccountId, workspace.counterpartyAccountId].filter((id): id is string => Boolean(id)));
    const initiatorStanding = await businessStandingService.forAccount(workspace.initiatorAccountId);
    const counterpartyStanding = workspace.counterpartyAccountId
      ? await businessStandingService.forAccount(workspace.counterpartyAccountId)
      : null;
    const view = {
      id: workspace.id,
      status: workspace.status,
      your_role: member.role,
      initiator: {
        account_id: workspace.initiatorAccountId,
        display_name: initiator?.displayName ?? 'Business',
        verification: initiatorStanding.verification,
        financial_access: initiatorStanding.financial_access,
      },
      counterparty: workspace.counterpartyAccountId
        ? {
            account_id: workspace.counterpartyAccountId,
            display_name: counterparty?.displayName ?? 'Business',
            verification: counterpartyStanding?.verification ?? 'unverified',
            financial_access: counterpartyStanding?.financial_access ?? 'unavailable',
          }
        : null,
      members: members.map((person) => ({
        user_id: person.userId,
        role: person.role,
        account_id: person.accountId,
        represents_business: person.accountId != null && businessIds.has(person.accountId),
      })),
    };
    if (member.role !== 'admin') {
      return view;
    }
    const invitations = await workspacesRepo.listInvitations(workspaceId);
    return { ...view, invitations: invitations.map(invitationSummary) };
  },

  async listWorkspaceMessages(userId: string, workspaceId: string) {
    await this.requireVisibleMember(userId, workspaceId);
    const messages = await workspacesRepo.listWorkspaceMessages(workspaceId);
    return messages.map((message) => ({
      id: message.id,
      body: message.body,
      author_user_id: message.authorUserId,
      created_at: message.createdAt,
    }));
  },

  async requireVisibleMember(userId: string, workspaceId: string) {
    const member = await workspacesRepo.findMember(workspaceId, userId);
    if (!member) {
      throw new AppError('workspace_not_found', 'Workspace not found', 404);
    }
    return member;
  },

  async declineInvitation(input: { userId: string; token: string }) {
    const invitation = await workspacesRepo.findInvitationByHash(hashInvitationToken(input.token));
    if (!invitation || invitation.status !== 'pending') {
      throw new AppError('invitation_unavailable', 'That invitation is no longer open', 400);
    }
    if (invitation.targetAccountId) {
      await accountService.requireAccess(input.userId, invitation.targetAccountId, AccountAccessRole.Viewer);
    }
    await workspacesRepo.setInvitationStatus(invitation.id, 'declined', input.userId);
    const workspace = await workspacesRepo.findWorkspace(invitation.workspaceId);
    if (workspace?.status === 'pending') {
      await workspacesRepo.setWorkspaceStatus(invitation.workspaceId, 'declined');
    }
    return { status: 'declined' as const };
  },

  async createTrade(input: {
    userId: string;
    integratorId: string;
    workspaceId: string;
    role: 'importer' | 'exporter';
    goods: string;
    usdCents: string;
    reference: string;
    reviewerName: string;
    fundingDeadline: string | null;
    performanceDeadline: string | null;
    milestones: { title: string; usdCents: string; evidenceKind: string }[];
    participants: { userId?: string | null; email?: string | null; name: string; organization: string; access: TradeAccess }[];
  }) {
    const member = await this.requireMember(input.userId, input.workspaceId);
    if (!canStartTrade(member.role)) {
      throw new AppError('workspace_access_denied', 'You cannot start a trade in this workspace', 403);
    }
    const workspace = await workspacesRepo.findWorkspace(input.workspaceId);
    if (!workspace || workspace.status !== 'active' || !workspace.counterpartyAccountId) {
      throw new AppError('workspace_not_active', 'The other business has not joined this workspace', 400);
    }
    const callerAccounts = await callerAccountIds(input.userId);
    const ownAccount = callerAccounts.find(
      (accountId) => accountId === workspace.initiatorAccountId || accountId === workspace.counterpartyAccountId,
    );
    if (!ownAccount) {
      throw new AppError('workspace_access_denied', 'A workspace member who is not one of the businesses cannot open a trade', 403);
    }
    const otherAccount = ownAccount === workspace.initiatorAccountId
      ? workspace.counterpartyAccountId
      : workspace.initiatorAccountId;
    const importerAccountId = input.role === 'importer' ? ownAccount : otherAccount;
    const exporterAccountId = input.role === 'exporter' ? ownAccount : otherAccount;
    const parsed = parseTermsBody({
      goods: input.goods,
      usdCents: input.usdCents,
      reviewerName: input.reviewerName,
      fundingDeadline: input.fundingDeadline,
      performanceDeadline: input.performanceDeadline,
      milestones: input.milestones.map((milestone) => ({
        title: milestone.title,
        usdCents: milestone.usdCents,
        evidenceKind: milestone.evidenceKind,
        disputeWindowDays: 7,
      })),
    });
    if (!parsed.ok) {
      throw new AppError('terms_invalid', parsed.error, 400);
    }
    const trade = await workspacesRepo.insertTrade({
      workspaceId: workspace.id,
      importerAccountId,
      exporterAccountId,
      reference: input.reference,
      goods: parsed.body.goods,
      usdCents: parsed.body.usd_cents,
      reviewerName: parsed.body.reviewer_name,
      fundingDeadline: parsed.body.funding_deadline,
      performanceDeadline: parsed.body.performance_deadline,
      createdBy: input.userId,
    });
    await workspacesRepo.insertTermsVersion({
      tradeId: trade.id,
      accountId: ownAccount,
      note: 'Opening terms',
      body: parsed.body as unknown as Record<string, unknown>,
      bodySha256: hashTermsBody(parsed.body),
    });
    for (const milestone of parsed.body.milestones) {
      await workspacesRepo.insertMilestone({
        tradeId: trade.id,
        position: milestone.position,
        title: milestone.title,
        usdCents: milestone.usd_cents,
        evidenceKind: milestone.evidence_kind,
        disputeWindowDays: milestone.dispute_window_days,
      });
    }
    for (const person of input.participants) {
      if (!person.userId && !person.email) {
        throw new AppError('participant_required', 'A guest needs a person or an email', 400);
      }
      const grant = guestGrant(person.access);
      await workspacesRepo.insertParticipant({
        tradeId: trade.id,
        userId: person.userId ?? null,
        accountId: null,
        email: person.email ?? null,
        name: person.name,
        organization: person.organization,
        access: grant.access,
        canSignTerms: grant.canSignTerms,
        canSignSafe: grant.canSignSafe,
      });
    }
    await workspacesRepo.insertActivity(trade.id, 'The trade was opened. Guest access does not include a signature.');
    return trade;
  },

  async addParticipant(input: {
    userId: string;
    tradeId: string;
    name: string;
    organization: string;
    email: string | null;
    userIdToAdd: string | null;
    access: TradeAccess;
  }): Promise<ParticipantRecord & { emailSent: boolean }> {
    const trade = await this.requireReadableTrade(input.userId, input.tradeId);
    const accountIds = await callerAccountIds(input.userId);
    const addingAccountId = accountIds.find(
      (accountId) => accountId === trade.importerAccountId || accountId === trade.exporterAccountId,
    );
    if (!addingAccountId) {
      throw new AppError('trade_access_denied', 'Only a business on this trade can add a person', 403);
    }
    const grant = guestGrant(input.access);
    const participant = await workspacesRepo.insertParticipant({
      tradeId: trade.id,
      userId: input.userIdToAdd,
      accountId: null,
      email: input.email,
      name: input.name,
      organization: input.organization,
      access: grant.access,
      canSignTerms: false,
      canSignSafe: false,
    });
    await workspacesRepo.insertActivity(
      trade.id,
      `${input.name} joined this trade with ${input.access}. A guest cannot sign or see private funding.`,
    );
    const delivery = participant.email
      ? await invitationEmailService.sendTradeParticipant({
          participantId: participant.id,
          tradeId: trade.id,
          email: participant.email,
          invitingBusinessName: (await accountsRepo.findById(addingAccountId))?.displayName ?? 'A business',
          canAttach: grant.access === 'view_message_attach',
        })
      : { emailSent: false };
    return { ...participant, emailSent: delivery.emailSent };
  },

  async readTrade(userId: string, tradeId: string): Promise<SharedTradeResponse> {
    const trade = await this.requireReadableTrade(userId, tradeId);
    const [milestones, messages, documents, participants, activity, financeRows] = await Promise.all([
      workspacesRepo.listMilestones(trade.id),
      workspacesRepo.listTradeMessages(trade.id),
      workspacesRepo.listDocuments(trade.id),
      workspacesRepo.listParticipants(trade.id),
      workspacesRepo.listActivity(trade.id),
      workspacesRepo.listPrivateFinance(trade.id),
    ]);
    const accountIds = await callerAccountIds(userId);
    const ownFinance = financeVisibleToCaller(financeRows, accountIds);
    const importerAccount = await accountsRepo.findById(trade.importerAccountId);
    const exporterAccount = await accountsRepo.findById(trade.exporterAccountId);
    const importerStanding = importerAccount
      ? await businessStandingService.forAccount(trade.importerAccountId)
      : { verification: 'unverified' as const, financial_access: 'unavailable' as const };
    const exporterStanding = exporterAccount
      ? await businessStandingService.forAccount(trade.exporterAccountId)
      : { verification: 'unverified' as const, financial_access: 'unavailable' as const };
    const directFundings = await tradeDirectFundingsRepo.listForTrade(trade.id);
    const submittedCents = directFundings
      .filter((record) => record.status === 'submitted')
      .reduce((total, record) => total + BigInt(record.usdCents), 0n);
    const openCents = BigInt(trade.usdCents.split('.')[0] || '0')
      - BigInt(trade.confirmedFundedCents.split('.')[0] || '0')
      - submittedCents;
    const fundingOpenCents = openCents > 0n ? openCents : 0n;
    const response: SharedTradeResponse = {
      id: trade.id,
      workspace_id: trade.workspaceId,
      reference: trade.reference,
      goods: trade.goods,
      usd_cents: trade.usdCents,
      commercial_phase: trade.commercialPhase,
      escrow_status: trade.escrowStatus,
      reviewer_name: trade.reviewerName,
      milestones: milestones.map((milestone) => ({
        id: milestone.id,
        title: milestone.title,
        usd_cents: milestone.usdCents,
        evidence_kind: milestone.evidenceKind,
        dispute_window_days: milestone.disputeWindowDays,
        task_status: milestone.taskStatus,
      })),
      messages: messages.map((message) => ({
        id: message.id,
        body: message.body,
        author_user_id: message.authorUserId,
        author_role: message.authorUserId === importerAccount?.ownerUserId
          ? 'importer' as const
          : message.authorUserId === exporterAccount?.ownerUserId
            ? 'exporter' as const
            : 'guest' as const,
        created_at: message.createdAt instanceof Date ? message.createdAt.toISOString() : new Date(String(message.createdAt)).toISOString(),
      })),
      documents: documents.map((document) => ({
        id: document.id,
        name: document.name,
        milestone_id: document.milestoneId,
        media_type: document.mediaType,
        size_bytes: document.sizeBytes,
        sha256: document.sha256,
        stored: document.storageStatus === 'stored',
        added_at: document.createdAt,
      })),
      participants: participants.map((person) => ({
        id: person.id,
        user_id: person.userId,
        email: person.email,
        name: person.name,
        organization: person.organization,
        access: person.access,
      })),
      activity: activity.map((event) => ({ id: event.id, body: event.body, created_at: event.createdAt })),
      finance: ownFinance ? { kind: ownFinance.kind, payload: ownFinance.payload } : null,
      recorded_funding_cents: trade.fundedCents,
      confirmed_funded_cents: trade.confirmedFundedCents,
      escrow_on_chain: BigInt(trade.confirmedFundedCents.split('.')[0] || '0') >= BigInt(trade.usdCents.split('.')[0] || '0')
        && trade.escrowStatus !== 'agreed'
        && trade.escrowStatus !== 'awaiting_funds',
      your_role: accountIds.includes(trade.importerAccountId)
        ? 'importer'
        : accountIds.includes(trade.exporterAccountId)
          ? 'exporter'
          : 'guest',
      importer_name: importerAccount?.displayName ?? 'Importer',
      importer_verification: importerStanding.verification,
      importer_financial_access: importerStanding.financial_access,
      exporter_name: exporterAccount?.displayName ?? 'Exporter',
      exporter_verification: exporterStanding.verification,
      exporter_financial_access: exporterStanding.financial_access,
      frozen_at: trade.frozenAt,
      freeze_lift_importer_at: trade.freezeLiftImporterAt,
      freeze_lift_exporter_at: trade.freezeLiftExporterAt,
      safe: await this.tradeSafeView(trade.id),
      direct_fundings: directFundings.map((record) => ({
        id: record.id,
        tx_hash: record.txHash,
        from_address: record.fromAddress,
        usd_cents: record.usdCents,
        token_symbol: record.tokenSymbol,
        status: record.status,
        confirmations: record.confirmations,
        failure_reason: record.failureReason,
        escrow_funding: record.status === 'confirmed',
        created_at: record.createdAt,
      })),
      funding_open_cents: fundingOpenCents.toString(),
      proposals: (await safesRepo.listProposalsForTrade(trade.id)).map((proposal) => ({
        id: proposal.id,
        safe_id: proposal.safeId,
        kind: proposal.kind,
        status: proposal.status,
        terms_version_id: proposal.termsVersionId,
        milestone_id: proposal.milestoneId,
        recipient: proposal.recipient,
        amount_base: proposal.amountBase,
        token_symbol: proposal.tokenSymbol,
        execution_tx_hash: proposal.executionTxHash,
      })),
      ramp_records: (await tradeRampService.list(trade.id)).map((record) => ({
        id: record.id,
        usd_cents: record.usdCents,
        status: 'unverified' as const,
        verified: false as const,
        provider_payment: false as const,
        escrow_funding: false as const,
        provider: record.provider,
      })),
      catalogue: await (await import('./trade-schedule.service.js')).tradeScheduleService.view(trade.id),
      effective_terms_version_id: trade.effectiveTermsVersionId,
      terms_versions: (await workspacesRepo.listTerms(trade.id)).map((version) => ({
        id: version.id,
        version: version.version,
        note: version.note,
        body_sha256: version.bodySha256,
        body: version.body,
        importer_signed_at: version.importerSignedAt,
        exporter_signed_at: version.exporterSignedAt,
        locked_at: version.lockedAt,
      })),
    };
    if (sharedPayloadHasPrivateFinance({ ...response, finance: null })) {
      throw new AppError('private_finance_leak', 'The shared trade response included private funding', 500);
    }
    return response;
  },

  async postMessage(userId: string, tradeId: string, body: string) {
    const trade = await workspacesRepo.findTrade(tradeId);
    if (!trade) throw new AppError('trade_not_found', 'Trade not found', 404);
    const access = await this.accessFor(userId, trade);
    if (!canPostTradeMessage(access)) {
      throw new AppError('trade_access_denied', 'You cannot post on this trade', 403);
    }
    return workspacesRepo.insertTradeMessage(trade.id, userId, body.trim());
  },

  async attachDocument(userId: string, tradeId: string, input: { name: string; mediaType: string; sizeBytes: number; milestoneId: string | null }) {
    const trade = await workspacesRepo.findTrade(tradeId);
    if (!trade) throw new AppError('trade_not_found', 'Trade not found', 404);
    const access = await this.accessFor(userId, trade);
    if (!canAttachTradeDocument(access)) {
      throw new AppError('trade_access_denied', 'This guest can view and message. Attaching a document is a separate permission.', 403);
    }
    const document = await workspacesRepo.insertDocument({
      tradeId: trade.id,
      milestoneId: input.milestoneId,
      name: input.name,
      mediaType: input.mediaType,
      sizeBytes: input.sizeBytes,
      addedByUserId: userId,
    });
    await workspacesRepo.insertActivity(trade.id, `${input.name} was attached. A guest attachment is not a signature.`);
    return document;
  },

  async signTerms(userId: string, tradeId: string, versionId: string) {
    const trade = await workspacesRepo.findTrade(tradeId);
    if (!trade) throw new AppError('trade_not_found', 'Trade not found', 404);
    const side = await this.signingSide(userId, trade);
    const signingAccountId = side === 'importer' ? trade.importerAccountId : trade.exporterAccountId;
    await businessStandingService.requireKybVerified(signingAccountId);
    const version = await workspacesRepo.findTerms(trade.id, versionId);
    if (!version) throw new AppError('terms_not_found', 'That terms version is not on this trade', 404);
    const versions = await workspacesRepo.listTerms(trade.id);
    const latest = versions[versions.length - 1];
    if (!latest || latest.id !== version.id) {
      throw new AppError('terms_not_current', 'Sign the current terms version. An older signature stays on its own version.', 409);
    }
    if (version.lockedAt) {
      throw new AppError('terms_locked', 'This terms version is already locked.', 409);
    }
    const body = version.body as unknown as TermsBody;
    const completing = side === 'importer' ? Boolean(version.exporterSignedAt) : Boolean(version.importerSignedAt);
    if (completing && BigInt(trade.confirmedFundedCents.split('.')[0] || '0') > BigInt(body.usd_cents)) {
      throw new AppError('terms_below_funding', 'Both businesses can adopt a new version only when it covers the confirmed escrow funding.', 409);
    }
    if (side === 'importer' && version.importerSignedAt) {
      throw new AppError('already_signed', 'You already signed this terms version.', 400);
    }
    if (side === 'exporter' && version.exporterSignedAt) {
      throw new AppError('already_signed', 'You already signed this terms version.', 400);
    }
    const signed = await workspacesRepo.signTermsVersion({
      versionId: version.id,
      side,
      userId,
      signedAt: new Date(),
    });
    if (!signed) throw new AppError('terms_not_found', 'That terms version is not on this trade', 404);
    let commercialPhase = trade.commercialPhase;
    let escrowStatus = trade.escrowStatus;
    if (signed.importerSignedAt && signed.exporterSignedAt) {
      const lockedAt = new Date();
      await workspacesRepo.lockTermsVersion(version.id, lockedAt);
      if (trade.escrowStatus === 'agreed') {
        commercialPhase = 'terms_locked';
        escrowStatus = 'awaiting_funds';
      }
      const body = signed.body as unknown as TermsBody;
      await workspacesRepo.applyEffectiveTerms({
        tradeId: trade.id,
        versionId: version.id,
        goods: body.goods,
        usdCents: body.usd_cents,
        reviewerName: body.reviewer_name,
        fundingDeadline: body.funding_deadline,
        performanceDeadline: body.performance_deadline,
        commercialPhase,
        escrowStatus,
      });
      await this.replaceMilestonesIfChanged(trade.id, body);
      if (trade.effectiveTermsVersionId && trade.effectiveTermsVersionId !== version.id) {
        const { tradeSettlementService } = await import('./trade-settlement.service.js');
        await tradeSettlementService.invalidateOpen(
          trade.id,
          version.id,
          'Rheza will not sign or execute proposals for the previous terms. Stored signatures remain. This is not an on-chain cancellation and does not change funding, release, or refund status.',
        );
      }
    }
    await workspacesRepo.insertActivity(
      trade.id,
      `The ${side} signed terms version ${version.version}. This is a commercial signature for that version only. It does not sign a Safe transaction.`,
    );
    return {
      terms_version_id: version.id,
      version: version.version,
      body_sha256: version.bodySha256,
      side,
      commercial_phase: commercialPhase,
      escrow_status: escrowStatus,
      effective: Boolean(signed.importerSignedAt && signed.exporterSignedAt),
    };
  },

  async proposeTerms(userId: string, tradeId: string, input: {
    note: string;
    goods: string;
    usdCents: string;
    reviewerName: string;
    fundingDeadline: string | null;
    performanceDeadline: string | null;
    milestones: { title: string; usdCents: string; evidenceKind: string; disputeWindowDays?: number }[];
  }) {
    const trade = await workspacesRepo.findTrade(tradeId);
    if (!trade) throw new AppError('trade_not_found', 'Trade not found', 404);
    if (trade.commercialPhase === 'frozen') {
      throw new AppError('trade_frozen', 'The whole trade is frozen. Terms stay as they are until the freeze is lifted.', 409);
    }
    const side = await this.signingSide(userId, trade);
    const parsed = parseTermsBody(input);
    if (!parsed.ok) throw new AppError('terms_invalid', parsed.error, 400);
    const accountIds = await callerAccountIds(userId);
    const accountId = side === 'importer' ? trade.importerAccountId : trade.exporterAccountId;
    if (!accountIds.includes(accountId)) {
      throw new AppError('signature_denied', 'This person cannot propose terms.', 403);
    }
    const created = await workspacesRepo.insertTermsVersion({
      tradeId: trade.id,
      accountId,
      note: input.note.trim(),
      body: parsed.body as unknown as Record<string, unknown>,
      bodySha256: hashTermsBody(parsed.body),
    });
    if (!trade.effectiveTermsVersionId && !fundedEscrow(trade.escrowStatus)) {
      await workspacesRepo.updateOpenTerms({
        tradeId: trade.id,
        goods: parsed.body.goods,
        usdCents: parsed.body.usd_cents,
        reviewerName: parsed.body.reviewer_name,
        fundingDeadline: parsed.body.funding_deadline,
        performanceDeadline: parsed.body.performance_deadline,
      });
      await this.replaceMilestonesIfChanged(trade.id, parsed.body);
    }
    await workspacesRepo.insertActivity(
      trade.id,
      `Terms version ${created.version} was proposed. Signatures on earlier versions stay on those versions and do not approve this one. Existing Safe proposals are unchanged.`,
    );
    return {
      terms_version_id: created.id,
      version: created.version,
      body_sha256: created.bodySha256,
      effective_terms_version_id: trade.effectiveTermsVersionId,
    };
  },

  async recordPrivateFinance(input: {
    userId: string;
    integratorId: string;
    tradeId: string;
    accountId: string;
    kind: 'bridge' | 'factoring';
    payload: Record<string, unknown>;
  }) {
    await accountService.requireAccess(input.userId, input.accountId, AccountAccessRole.Admin);
    const trade = await workspacesRepo.findTrade(input.tradeId);
    if (!trade) throw new AppError('trade_not_found', 'Trade not found', 404);
    if (input.accountId !== trade.importerAccountId && input.accountId !== trade.exporterAccountId) {
      throw new AppError('trade_access_denied', 'Private funding stays on one of the two businesses', 403);
    }
    await workspacesRepo.insertPrivateFinance({
      tradeId: trade.id,
      accountId: input.accountId,
      kind: input.kind,
      payload: input.payload,
    });
  },

  async revokeInvitation(input: { userId: string; workspaceId: string; invitationId: string }) {
    const member = await this.requireMember(input.userId, input.workspaceId);
    if (member.role !== 'admin') {
      throw new AppError('workspace_access_denied', 'An admin revokes the invitation', 403);
    }
    const invitation = await workspacesRepo.findInvitationById(input.workspaceId, input.invitationId);
    if (!invitation || invitation.status !== 'pending') {
      throw new AppError('invitation_unavailable', 'That invitation is no longer open', 400);
    }
    await workspacesRepo.setInvitationStatus(invitation.id, 'revoked');
    return { status: 'revoked' as const };
  },

  async associateBusiness(input: { userId: string; integratorId: string; workspaceId: string; accountId: string }) {
    await requireBusiness(input.userId, input.accountId, input.integratorId);
    await this.requireMember(input.userId, input.workspaceId);
    const workspace = await workspacesRepo.findWorkspace(input.workspaceId);
    if (!workspace || workspace.integratorId !== input.integratorId) {
      throw new AppError('workspace_not_found', 'Workspace not found', 404);
    }
    if (workspace.counterpartyAccountId && workspace.counterpartyAccountId !== input.accountId && workspace.initiatorAccountId !== input.accountId) {
      throw new AppError('business_association_denied', 'This workspace already has its two businesses', 403);
    }
    if (workspace.initiatorAccountId === input.accountId) {
      return { associated: true, counterparty_account_id: workspace.counterpartyAccountId };
    }
    const invitation = await workspacesRepo.findAcceptedCounterpartyInvitation(workspace.id, input.userId);
    if (!invitation) {
      throw new AppError('business_association_denied', 'An external member must be invited as the counterparty and must administer the business account', 403);
    }
    if (workspace.counterpartyAccountId && workspace.counterpartyAccountId !== input.accountId) {
      throw new AppError('business_association_denied', 'This workspace already has its two businesses', 403);
    }
    await workspacesRepo.insertMember({
      workspaceId: workspace.id,
      userId: input.userId,
      accountId: input.accountId,
      role: 'member',
    });
    await workspacesRepo.setWorkspaceStatus(workspace.id, 'active', input.accountId);
    return { associated: true, counterparty_account_id: input.accountId };
  },

  async recordFunding(userId: string, tradeId: string, amountCents: string) {
    const trade = await workspacesRepo.findTrade(tradeId);
    if (!trade) throw new AppError('trade_not_found', 'Trade not found', 404);
    const side = await this.signingSide(userId, trade);
    if (side !== 'importer') {
      throw new AppError('funding_denied', 'The importer records the funding.', 403);
    }
    await this.requireTradeFinancialAccess(trade);
    if (trade.escrowStatus !== 'awaiting_funds' || !trade.effectiveTermsVersionId) {
      throw new AppError('funding_unavailable', 'Funding is recorded after both businesses lock the terms.', 409);
    }
    if (!/^\d{1,60}$/.test(amountCents) || amountCents === '0') {
      throw new AppError('amount_invalid', 'Enter the funding amount in cents.', 400);
    }
    const next = BigInt(trade.fundedCents) + BigInt(amountCents);
    if (next > BigInt(trade.usdCents)) {
      throw new AppError('amount_invalid', 'The recorded funding cannot exceed the effective terms.', 400);
    }
    const funded = await workspacesRepo.addFunding(trade.id, amountCents);
    await workspacesRepo.insertActivity(
      trade.id,
      `The importer recorded ${amountCents} cents as an application amount. This is not escrow funding and does not authorize a release or refund.`,
    );
    return {
      recorded_cents: funded,
      confirmed_funded_cents: trade.confirmedFundedCents,
      escrow_status: trade.escrowStatus,
      commercial_phase: trade.commercialPhase,
      on_chain: false,
    };
  },

  async recordRamp(userId: string, tradeId: string, amountCents: string) {
    const trade = await this.requireReadableTrade(userId, tradeId);
    await this.signingSide(userId, trade);
    if (!/^\d{1,60}$/.test(amountCents) || amountCents === '0') {
      throw new AppError('amount_invalid', 'Enter the USD amount in cents.', 400);
    }
    const recorded = await tradeRampService.record({ tradeId: trade.id, userId, usdCents: amountCents });
    await workspacesRepo.insertActivity(
      trade.id,
      `An unverified N3XT USD record of ${amountCents} cents was stored. It is not a confirmed provider payment and it does not fund escrow.`,
    );
    return {
      id: recorded.id,
      provider: recorded.provider,
      usd_cents: recorded.usdCents,
      status: 'unverified' as const,
      verified: false as const,
      provider_payment: false as const,
      escrow_funding: false as const,
      escrow: 'safe' as const,
      on_chain: false as const,
      money_movement: false as const,
      capabilities: tradeRampService.capabilities(),
    };
  },

  async rejectRampCapability(userId: string, tradeId: string, capability: keyof typeof RAMP_PENDING_MESSAGES) {
    await this.requireReadableTrade(userId, tradeId);
    throw new AppError('provider_pending', RAMP_PENDING_MESSAGES[capability], 409);
  },

  async tradeSafeView(tradeId: string) {
    const signers = await workspacesRepo.findTradeSigners(tradeId);
    if (!signers) return null;
    const safe = signers.safeId ? await safesRepo.findById(signers.safeId) : null;
    const ownersMatch = Boolean(
      safe && ownersMatchSigners(safe.owners, safe.threshold, {
        importerOwner: signers.importerOwner,
        exporterOwner: signers.exporterOwner,
        thirdOwner: signers.thirdOwner,
      }),
    );
    const chain = safe ? getChain(safe.chain) : null;
    return {
      safe_id: safe?.id ?? null,
      address: safe?.predictedAddress ?? null,
      deployment_status: safe?.deploymentStatus ?? null,
      threshold: safe?.threshold ?? null,
      owners_match: ownersMatch,
      chain: safe?.chain ?? null,
      chain_name: chain?.name ?? null,
      chain_id: chain?.evmChainId ?? null,
      signers: {
        importer: signers.importerOwner,
        exporter: signers.exporterOwner,
        third: signers.thirdOwner,
      },
    };
  },

  async raiseDispute(userId: string, tradeId: string, reason: string) {
    const trade = await workspacesRepo.findTrade(tradeId);
    if (!trade) throw new AppError('trade_not_found', 'Trade not found', 404);
    const side = await this.signingSide(userId, trade);
    if (trade.commercialPhase === 'frozen') {
      throw new AppError('trade_frozen', 'The whole trade is already frozen.', 409);
    }
    await workspacesRepo.freezeTrade(trade.id);
    const { tradeSettlementService } = await import('./trade-settlement.service.js');
    await tradeSettlementService.invalidateOpen(
      trade.id,
      null,
      'Rheza will not sign or execute open release or refund proposals while the trade is frozen. Stored signatures remain. This is not an on-chain cancellation and does not change funding, release, or refund status.',
    );
    await workspacesRepo.insertActivity(
      trade.id,
      `The ${side} froze the whole trade. ${reason.trim()} This is not an on-chain lock.`,
    );
    return { commercial_phase: 'frozen' as const };
  },

  async liftFreeze(userId: string, tradeId: string) {
    const trade = await workspacesRepo.findTrade(tradeId);
    if (!trade) throw new AppError('trade_not_found', 'Trade not found', 404);
    if (trade.commercialPhase !== 'frozen') {
      throw new AppError('trade_not_frozen', 'This trade is not frozen.', 409);
    }
    const side = await this.signingSide(userId, trade);
    await workspacesRepo.recordFreezeLift(trade.id, side, new Date());
    const current = await workspacesRepo.findTrade(trade.id);
    if (!current?.freezeLiftImporterAt || !current.freezeLiftExporterAt) {
      await workspacesRepo.insertActivity(trade.id, `The ${side} agreed to lift the freeze. The other business still has to agree.`);
      return { frozen: true, commercial_phase: 'frozen' as const };
    }
    const confirmed = BigInt(current.confirmedFundedCents.split('.')[0] || '0');
    const total = BigInt(current.usdCents.split('.')[0] || '0');
    const phase = confirmed >= total && current.escrowStatus === 'funded' ? 'executing' : current.effectiveTermsVersionId ? 'terms_locked' : 'negotiating';
    await workspacesRepo.setTradePhase(trade.id, phase, current.escrowStatus);
    await workspacesRepo.clearFrozenAt(trade.id);
    await workspacesRepo.insertActivity(trade.id, 'Both businesses agreed to lift the freeze. This is not an on-chain action.');
    return { frozen: false, commercial_phase: phase };
  },

  async authorizeArbitrator(userId: string, tradeId: string, arbitratorUserId: string) {
    const trade = await workspacesRepo.findTrade(tradeId);
    if (!trade) throw new AppError('trade_not_found', 'Trade not found', 404);
    const side = await this.signingSide(userId, trade);
    const accountId = side === 'importer' ? trade.importerAccountId : trade.exporterAccountId;
    if (arbitratorUserId === userId) {
      throw new AppError('arbitrator_denied', 'A party representative cannot authorize themselves as the arbitrator.', 403);
    }
    await workspacesRepo.authorizeArbitrator(trade.id, accountId, arbitratorUserId);
    const rows = await workspacesRepo.arbitratorAuthorizations(trade.id);
    const importer = rows.find((row) => row.accountId === trade.importerAccountId);
    const exporter = rows.find((row) => row.accountId === trade.exporterAccountId);
    const agreed = importer && exporter && importer.userId === exporter.userId ? importer.userId : null;
    await workspacesRepo.setArbitrator(trade.id, agreed);
    await workspacesRepo.insertActivity(
      trade.id,
      agreed
        ? 'Both businesses authorized the same independent arbitrator. That person can record a decision without another approval.'
        : `The ${side} named an independent arbitrator. The arbitrator is not authorized until both businesses name the same person.`,
    );
    return { arbitrator_user_id: agreed };
  },

  async recordRuling(userId: string, tradeId: string) {
    const trade = await workspacesRepo.findTrade(tradeId);
    if (!trade) throw new AppError('trade_not_found', 'Trade not found', 404);
    if (trade.commercialPhase !== 'frozen') {
      throw new AppError('trade_not_frozen', 'A ruling applies to a frozen trade.', 409);
    }
    if (!trade.arbitratorUserId || trade.arbitratorUserId !== userId) {
      throw new AppError('arbitrator_denied', 'Only the arbitrator authorized by both businesses can record this decision.', 403);
    }
    const confirmed = BigInt(trade.confirmedFundedCents.split('.')[0] || '0');
    const total = BigInt(trade.usdCents.split('.')[0] || '0');
    const phase = confirmed >= total && trade.escrowStatus === 'funded' ? 'executing' : trade.effectiveTermsVersionId ? 'terms_locked' : 'negotiating';
    await workspacesRepo.setTradePhase(trade.id, phase, trade.escrowStatus);
    await workspacesRepo.clearFrozenAt(trade.id);
    await workspacesRepo.insertActivity(
      trade.id,
      'The authorized arbitrator recorded a decision and lifted the freeze. This is not a commercial signature and not a Safe transaction signature. It does not move funds.',
    );
    return { commercial_phase: phase, frozen: false };
  },

  async createSettlementProposal(input: {
    userId: string;
    tradeId: string;
    kind: 'funding' | 'release' | 'refund';
    milestoneId?: string | null;
  }) {
    const trade = await workspacesRepo.findTrade(input.tradeId);
    if (!trade?.effectiveTermsVersionId) throw new AppError('terms_not_locked', 'Lock the terms before a Safe proposal.', 409);
    await this.signingSide(input.userId, trade);
    await this.requireTradeFinancialAccess(trade);
    if ((input.kind === 'release' || input.kind === 'refund') && trade.commercialPhase === 'frozen') {
      throw new AppError('trade_frozen', 'A frozen trade cannot create a release or refund proposal.', 409);
    }
    const signers = await workspacesRepo.findTradeSigners(trade.id);
    const tradeSafe = signers?.safeId ? await safesRepo.findById(signers.safeId) : null;
    if (!tradeSafe || tradeSafe.deploymentStatus !== 'deployed' || !signers) {
      throw new AppError('safe_not_deployed', 'The trade Safe has to be deployed before a settlement proposal.', 409);
    }
    if (!ownersMatchSigners(tradeSafe.owners, tradeSafe.threshold, signers)) {
      throw new AppError('safe_signers_mismatch', 'The deployed Safe owners or threshold do not match the authorized trade signers.', 409);
    }
    const importerTreasury = await safesRepo.findTreasury(trade.importerAccountId);
    const exporterTreasury = await safesRepo.findTreasury(trade.exporterAccountId);
    const confirmed = BigInt(trade.confirmedFundedCents.split('.')[0] || '0');
    const total = BigInt(trade.usdCents.split('.')[0] || '0');
    if (input.kind !== 'funding' && confirmed < total) {
      throw new AppError('escrow_not_confirmed', 'Settlement waits for a confirmed transfer into the deployed trade Safe. An application funding record does not authorize it.', 409);
    }
    const milestone = input.milestoneId
      ? (await workspacesRepo.listMilestones(trade.id)).find((item) => item.id === input.milestoneId) ?? null
      : null;
    if (input.kind !== 'funding' && !milestone) {
      throw new AppError('milestone_required', 'A release or refund names one milestone.', 400);
    }
    if (input.kind !== 'funding' && milestone) {
      const proposals = await safesRepo.listProposalsForTrade(trade.id);
      if (proposals.some((proposal) => proposal.milestoneId === milestone.id && proposalReservesEscrow(proposal))) {
        throw new AppError('escrow_reserved', 'This milestone already has an open release or refund proposal.', 409);
      }
      const reserved = openSettlementReservedCents(proposals, null);
      const settled = await tradeEscrowRepo.settledOutCents(trade.id);
      const next = BigInt(milestone.usdCents.split('.')[0] || '0');
      if (!settlementReservationFits({
        confirmedFundedCents: confirmed,
        settledOutCents: settled,
        reservedCents: reserved,
        nextCents: next,
      })) {
        throw new AppError(
          'escrow_reserved',
          'Open release and refund proposals cannot exceed the confirmed escrow balance.',
          409,
        );
      }
    }
    const { safeService } = await import('./safe.service.js');
    if (input.kind === 'funding') {
      if (!importerTreasury) throw new AppError('treasury_required', 'Funding is sent from the importer treasury Safe.', 409);
      const proposal = await safeService.createLinkedProposal(importerTreasury.id, {
        kind: 'funding',
        recipient: tradeSafe.predictedAddress,
        amountCents: trade.usdCents,
        tradeId: trade.id,
        termsVersionId: trade.effectiveTermsVersionId,
        milestoneId: null,
      });
      await workspacesRepo.insertActivity(
        trade.id,
        'A funding proposal was recorded. It is not escrow funding until a confirmed transfer reaches the deployed trade Safe.',
      );
      return { proposal_id: proposal.id, status: proposal.status, on_chain: false };
    }
    const treasury = input.kind === 'release' ? exporterTreasury : importerTreasury;
    if (!treasury || !milestone) {
      throw new AppError('treasury_required', 'The payment is sent only to that business treasury Safe.', 409);
    }
    const proposal = await safeService.createLinkedProposal(tradeSafe.id, {
      kind: input.kind,
      recipient: treasury.predictedAddress,
      amountCents: milestone.usdCents,
      importerTreasury: importerTreasury?.predictedAddress,
      exporterTreasury: exporterTreasury?.predictedAddress,
      tradeId: trade.id,
      termsVersionId: trade.effectiveTermsVersionId,
      milestoneId: milestone.id,
    });
    await workspacesRepo.insertActivity(
      trade.id,
      `A ${input.kind} proposal was recorded. It is not a confirmed transfer, and it does not settle the trade.`,
    );
    return { proposal_id: proposal.id, status: proposal.status, on_chain: false };
  },

  async recordSafeSigners(userId: string, tradeId: string, owners: string[]) {
    const trade = await workspacesRepo.findTrade(tradeId);
    if (!trade?.effectiveTermsVersionId) {
      throw new AppError('terms_not_locked', 'Record Safe signers after the commercial terms are locked.', 409);
    }
    const version = await workspacesRepo.findTerms(trade.id, trade.effectiveTermsVersionId);
    if (!version?.lockedAt) {
      throw new AppError('terms_not_locked', 'Record Safe signers after the commercial terms are locked.', 409);
    }
    await this.signingSide(userId, trade);
    await this.requireTradeFinancialAccess(trade);
    const parsed = tradeSafeSignerSet(owners);
    if (!parsed.ok) throw new AppError('signers_invalid', parsed.error, 400);
    await workspacesRepo.saveTradeSigners({
      tradeId: trade.id,
      termsVersionId: version.id,
      importerOwner: parsed.owners[0],
      exporterOwner: parsed.owners[1],
      thirdOwner: parsed.owners[2],
    });
    await workspacesRepo.insertActivity(
      trade.id,
      'Three Safe signer addresses were recorded for the locked terms. This does not deploy the Safe and does not sign a transaction.',
    );
    return { terms_version_id: version.id, owners: parsed.owners };
  },

  async tradeSafeDeployment(userId: string, tradeId: string) {
    const trade = await workspacesRepo.findTrade(tradeId);
    if (!trade) throw new AppError('trade_not_found', 'Trade not found', 404);
    await this.signingSide(userId, trade);
    await this.requireTradeFinancialAccess(trade);
    const signers = await workspacesRepo.findTradeSigners(trade.id);
    if (!signers) {
      throw new AppError('signers_required', 'A trade Safe needs exactly three distinct signer addresses before deployment.', 400);
    }
    if (!trade.effectiveTermsVersionId || signers.termsVersionId !== trade.effectiveTermsVersionId) {
      throw new AppError('terms_not_locked', 'Deploy from the locked effective terms.', 409);
    }
    return {
      accountId: trade.importerAccountId,
      owners: [signers.importerOwner, signers.exporterOwner, signers.thirdOwner] as [string, string, string],
      safeId: signers.safeId,
      termsVersionId: signers.termsVersionId,
    };
  },

  async attachRecordedSafe(tradeId: string, safeId: string) {
    await workspacesRepo.attachTradeSafe(tradeId, safeId);
    const { safesRepo } = await import('../db/repositories/safes.repo.js');
    await safesRepo.attachSafeToTrade(safeId, tradeId);
  },

  async replaceMilestonesIfChanged(tradeId: string, body: TermsBody) {
    const current = await workspacesRepo.listMilestones(tradeId);
    const next = body.milestones;
    const same = current.length === next.length && current.every((milestone, index) => {
      const item = next[index];
      return Boolean(
        item
        && milestone.position === item.position
        && milestone.title === item.title
        && milestone.usdCents.split('.')[0] === item.usd_cents
        && milestone.evidenceKind === item.evidence_kind,
      );
    });
    if (same) return;
    try {
      await workspacesRepo.replaceMilestones(tradeId, next.map((milestone) => ({
        position: milestone.position,
        title: milestone.title,
        usdCents: milestone.usd_cents,
        evidenceKind: milestone.evidence_kind,
        disputeWindowDays: milestone.dispute_window_days,
      })));
    } catch (error) {
      if (typeof error === 'object' && error !== null && 'code' in error && error.code === '23503') {
        throw new AppError(
          'milestones_in_use',
          'Evidence is already attached to these milestones. The proposed version stays on record and does not replace them.',
          409,
        );
      }
      throw error;
    }
  },

  async requireTradeFinancialAccess(trade: TradeRecord): Promise<void> {
    await businessStandingService.requireFinancialAccess(trade.importerAccountId);
    await businessStandingService.requireFinancialAccess(trade.exporterAccountId);
  },

  async signingSide(userId: string, trade: TradeRecord): Promise<'importer' | 'exporter'> {
    const accounts = await accountsRepo.listAccessibleByUserId(userId);
    const importer = accounts.find((account) => account.id === trade.importerAccountId);
    const exporter = accounts.find((account) => account.id === trade.exporterAccountId);
    const importerAdmin = Boolean(importer && accountService.roleMeets(importer.role, AccountAccessRole.Admin));
    const exporterAdmin = Boolean(exporter && accountService.roleMeets(exporter.role, AccountAccessRole.Admin));
    const participant = await workspacesRepo.findParticipantByUser(trade.id, userId);
    if (participant && !canSignTradeTerms(participant.canSignTerms) && !importerAdmin && !exporterAdmin) {
      throw new AppError('signature_denied', 'This person cannot sign the commercial terms or a Safe transaction', 403);
    }
    if (importerAdmin === exporterAdmin) {
      throw new AppError('signature_denied', 'Only an authorized representative of one business can sign these terms', 403);
    }
    return importerAdmin ? 'importer' : 'exporter';
  },

  async requireMember(userId: string, workspaceId: string) {
    const member = await workspacesRepo.findMember(workspaceId, userId);
    if (!member) {
      throw new AppError('workspace_access_denied', 'You are not a member of this workspace', 403);
    }
    return member;
  },

  async requireReadableTrade(userId: string, tradeId: string): Promise<TradeRecord> {
    const trade = await workspacesRepo.findTrade(tradeId);
    if (!trade) throw new AppError('trade_not_found', 'Trade not found', 404);
    const access = await this.accessFor(userId, trade);
    if (!canReadTrade(access)) {
      throw new AppError('trade_not_found', 'Trade not found', 404);
    }
    return trade;
  },

  async accessFor(userId: string, trade: TradeRecord) {
    const accountIds = await callerAccountIds(userId);
    const participant = await workspacesRepo.findParticipantByUser(trade.id, userId);
    return {
      trade: { importerAccountId: trade.importerAccountId, exporterAccountId: trade.exporterAccountId },
      accountIds,
      participantAccess: participant?.access ?? null,
    };
  },

  async listVisibleTrades(userId: string, workspaceId: string) {
    await this.requireMember(userId, workspaceId);
    const trades = await workspacesRepo.listTrades(workspaceId);
    const accountIds = await callerAccountIds(userId);
    const visible = [];
    for (const trade of trades) {
      const participant = await workspacesRepo.findParticipantByUser(trade.id, userId);
      const access = {
        trade: { importerAccountId: trade.importerAccountId, exporterAccountId: trade.exporterAccountId },
        accountIds,
        participantAccess: participant?.access ?? null,
      };
      if (!canReadTrade(access)) continue;
      const versions = await workspacesRepo.listTerms(trade.id);
      const effective = versions.find((version) => version.id === trade.effectiveTermsVersionId) ?? null;
      const open = versions[versions.length - 1] ?? null;
      const shown = effective ?? open;
      const [milestones, documents] = await Promise.all([
        workspacesRepo.listMilestones(trade.id),
        workspacesRepo.listDocuments(trade.id),
      ]);
      const yourRole = accountIds.includes(trade.importerAccountId)
        ? 'importer'
        : accountIds.includes(trade.exporterAccountId)
          ? 'exporter'
          : 'guest';
      visible.push({
        id: trade.id,
        reference: trade.reference,
        goods: trade.goods,
        usd_cents: trade.usdCents,
        commercial_phase: trade.commercialPhase,
        escrow_status: trade.escrowStatus,
        your_role: yourRole,
        importer_signed_at: shown?.importerSignedAt ?? null,
        exporter_signed_at: shown?.exporterSignedAt ?? null,
        effective_terms_version_id: trade.effectiveTermsVersionId,
        open_terms_version_id: open?.id ?? null,
        frozen: trade.commercialPhase === 'frozen',
        milestones: milestones.map((milestone) => ({
          id: milestone.id,
          title: milestone.title,
          usd_cents: milestone.usdCents,
          evidence_kind: milestone.evidenceKind,
          task_status: milestone.taskStatus,
        })),
        documents: documents.map((document) => ({
          id: document.id,
          milestone_id: document.milestoneId,
        })),
      });
    }
    if (sharedPayloadHasPrivateFinance({ trades: visible })) {
      throw new AppError('private_finance_leak', 'The shared trade list included private funding', 500);
    }
    return visible;
  },

  /** Every trade the caller can read, across all of their workspaces. */
  async listAllVisibleTrades(userId: string) {
    const workspaces = await workspacesRepo.listWorkspacesForUser(userId);
    const names = new Map<string, string>();
    const nameOf = async (accountId: string) => {
      if (!names.has(accountId)) {
        names.set(accountId, (await accountsRepo.findById(accountId))?.displayName ?? 'Business');
      }
      return names.get(accountId) ?? 'Business';
    };
    const all = [];
    for (const workspace of workspaces) {
      const trades = await this.listVisibleTrades(userId, workspace.id);
      const records = await Promise.all(trades.map((trade) => workspacesRepo.findTrade(trade.id)));
      for (const [index, trade] of trades.entries()) {
        const record = records[index];
        if (!record) continue;
        all.push({
          ...trade,
          workspace_id: workspace.id,
          importer_name: await nameOf(record.importerAccountId),
          exporter_name: await nameOf(record.exporterAccountId),
        });
      }
    }
    return all;
  },
};

export type { WorkspaceRole };
