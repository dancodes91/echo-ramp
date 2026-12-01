import { FastifyInstance, FastifyPluginAsync, FastifyRequest } from 'fastify';

import type { SafeContractCall } from '../../adapters/safe/safe.provider.js';
import { AppError, UnauthorizedError } from '../../errors/app.error.js';
import { parseBody, parseParams } from '../../lib/validate.js';
import {
  acceptInvitationSchema,
  deploymentRecordSchema,
  directFundingCallSchema,
  directFundingReportSchema,
  tradeDocumentParamsSchema,
  tradeDocumentUploadSchema,
  addParticipantSchema,
  createTradeSchema,
  createWorkspaceSchema,
  invitationTokenParamsSchema,
  privateFinanceSchema,
  tradeDocumentSchema,
  tradeMessageSchema,
  tradeParamsSchema,
  tradeSignatureSchema,
  termsRevisionSchema,
  fundingRecordSchema,
  rampRecordSchema,
  safeSignerSchema,
  invitationIdParamsSchema,
  associateBusinessSchema,
  settlementProposalSchema,
  disputeSchema,
  catalogueShapeSchema,
  reconciliationCheckSchema,
  scheduleGateParamsSchema,
  gateResultSchema,
  gateObjectionSchema,
  gateDirectionSchema,
  gateEvidenceSchema,
  arbitratorSchema,
  workspaceMessageSchema,
  workspaceParamsSchema,
} from '../../schemas/workspaces.schema.js';
import { workspaceService } from '../../services/workspace.service.js';
import { safeService } from '../../services/safe.service.js';
import { directFundingView, tradeDirectFundingService } from '../../services/trade-direct-funding.service.js';
import { documentView, tradeDocumentService } from '../../services/trade-document.service.js';
import { tradeScheduleService } from '../../services/trade-schedule.service.js';

function principal(request: FastifyRequest) {
  if (!request.principal) {
    throw new UnauthorizedError();
  }
  return request.principal;
}

function deploymentCallView(call: SafeContractCall | null) {
  return call ? { to: call.to, data: call.data, value: call.value, chain_id: call.chainId } : null;
}

export const clientWorkspaceRoutes: FastifyPluginAsync = async (app: FastifyInstance) => {
  app.get('/workspaces', async (request) => {
    const actor = principal(request);
    const workspaces = await workspaceService.listWorkspaces(actor.userId);
    return {
      workspaces: workspaces.map((workspace) => ({
        id: workspace.id,
        status: workspace.status,
        initiator_account_id: workspace.initiatorAccountId,
        counterparty_account_id: workspace.counterpartyAccountId,
      })),
    };
  });

  app.post('/workspaces', async (request) => {
    const actor = principal(request);
    const body = parseBody(createWorkspaceSchema, request.body);
    const created = await workspaceService.createWorkspace({
      userId: actor.userId,
      integratorId: actor.integratorId,
      accountId: body.account_id,
      counterpartyAccountId: body.counterparty_account_id,
      counterpartyEmail: body.counterparty_email,
    });
    return {
      workspace: {
        id: created.workspace.id,
        status: created.workspace.status,
      },
      invitation_token: created.invitationToken,
      invitation_id: created.invitationId,
      email_sent: created.emailSent,
    };
  });

  app.get('/workspaces/invitations/:token', async (request) => {
    principal(request);
    const params = parseParams(invitationTokenParamsSchema, request.params);
    return workspaceService.previewInvitation(params.token);
  });

  app.post('/workspaces/invitations/:token/accept', async (request) => {
    const actor = principal(request);
    const params = parseParams(invitationTokenParamsSchema, request.params);
    const body = parseBody(acceptInvitationSchema, request.body ?? {});
    const workspace = await workspaceService.acceptInvitation({
      userId: actor.userId,
      integratorId: actor.integratorId,
      token: params.token,
      accountId: body.account_id ?? actor.accountId,
    });
    return { workspace_id: workspace?.id ?? null, status: workspace?.status ?? 'active' };
  });

  app.post('/workspaces/invitations/:token/decline', async (request) => {
    const actor = principal(request);
    const params = parseParams(invitationTokenParamsSchema, request.params);
    return workspaceService.declineInvitation({ userId: actor.userId, token: params.token });
  });

  app.post('/workspaces/:workspaceId/invitations', async (request) => {
    const actor = principal(request);
    const params = parseParams(workspaceParamsSchema, request.params);
    const body = parseBody(createWorkspaceSchema.pick({ counterparty_account_id: true, counterparty_email: true }), request.body);
    const invited = await workspaceService.invite({
      userId: actor.userId,
      workspaceId: params.workspaceId,
      email: body.counterparty_email,
      targetAccountId: body.counterparty_account_id,
    });
    return { invitation_token: invited.invitationToken, invitation_id: invited.invitationId, email_sent: invited.emailSent };
  });

  app.post('/workspaces/:workspaceId/invitations/:invitationId/renew', async (request) => {
    const actor = principal(request);
    const params = parseParams(invitationIdParamsSchema, request.params);
    const renewed = await workspaceService.renewInvitation({
      userId: actor.userId,
      workspaceId: params.workspaceId,
      invitationId: params.invitationId,
    });
    return {
      invitation_token: renewed.invitationToken,
      invitation_id: renewed.invitationId,
      email_sent: renewed.emailSent,
    };
  });

  app.post('/workspaces/:workspaceId/invitations/:invitationId/revoke', async (request) => {
    const actor = principal(request);
    const params = parseParams(invitationIdParamsSchema, request.params);
    return workspaceService.revokeInvitation({
      userId: actor.userId,
      workspaceId: params.workspaceId,
      invitationId: params.invitationId,
    });
  });

  app.post('/workspaces/:workspaceId/association', async (request) => {
    const actor = principal(request);
    const params = parseParams(workspaceParamsSchema, request.params);
    const body = parseBody(associateBusinessSchema, request.body);
    return workspaceService.associateBusiness({
      userId: actor.userId,
      integratorId: actor.integratorId,
      workspaceId: params.workspaceId,
      accountId: body.account_id,
    });
  });

  app.get('/workspaces/:workspaceId', async (request) => {
    const actor = principal(request);
    const params = parseParams(workspaceParamsSchema, request.params);
    return { workspace: await workspaceService.readWorkspace(actor.userId, params.workspaceId) };
  });

  app.get('/workspaces/:workspaceId/messages', async (request) => {
    const actor = principal(request);
    const params = parseParams(workspaceParamsSchema, request.params);
    return { messages: await workspaceService.listWorkspaceMessages(actor.userId, params.workspaceId) };
  });

  app.get('/workspaces/:workspaceId/trades', async (request) => {
    const actor = principal(request);
    const params = parseParams(workspaceParamsSchema, request.params);
    const trades = await workspaceService.listVisibleTrades(actor.userId, params.workspaceId);
    return { trades };
  });

  app.post('/workspaces/:workspaceId/messages', async (request) => {
    const actor = principal(request);
    const params = parseParams(workspaceParamsSchema, request.params);
    const body = parseBody(workspaceMessageSchema, request.body);
    await workspaceService.requireMember(actor.userId, params.workspaceId);
    const { workspacesRepo } = await import('../../db/repositories/workspaces.repo.js');
    await workspacesRepo.insertWorkspaceMessage(params.workspaceId, actor.userId, body.body);
    return { posted: true };
  });

  app.post('/workspaces/:workspaceId/trades', async (request) => {
    const actor = principal(request);
    const params = parseParams(workspaceParamsSchema, request.params);
    const body = parseBody(createTradeSchema, request.body);
    const trade = await workspaceService.createTrade({
      userId: actor.userId,
      integratorId: actor.integratorId,
      workspaceId: params.workspaceId,
      role: body.role,
      goods: body.goods,
      usdCents: body.usd_cents,
      reference: body.reference,
      reviewerName: body.reviewer_name,
      fundingDeadline: body.funding_deadline ?? null,
      performanceDeadline: body.performance_deadline ?? null,
      milestones: body.milestones.map((milestone) => ({
        title: milestone.title,
        usdCents: milestone.usd_cents,
        evidenceKind: milestone.evidence_kind,
      })),
      participants: (body.participants ?? []).map((person) => ({
        userId: person.user_id,
        email: person.email,
        name: person.name,
        organization: person.organization,
        access: person.access,
      })),
    });
    return { trade_id: trade.id };
  });

  app.get('/trades', async (request) => {
    const actor = principal(request);
    return { trades: await workspaceService.listAllVisibleTrades(actor.userId) };
  });

  app.get('/trades/:tradeId', async (request) => {
    const actor = principal(request);
    const params = parseParams(tradeParamsSchema, request.params);
    return { trade: await workspaceService.readTrade(actor.userId, params.tradeId) };
  });

  app.post('/trades/:tradeId/participants', async (request) => {
    const actor = principal(request);
    const params = parseParams(tradeParamsSchema, request.params);
    const body = parseBody(addParticipantSchema, request.body);
    const participant = await workspaceService.addParticipant({
      userId: actor.userId,
      tradeId: params.tradeId,
      name: body.name,
      organization: body.organization,
      email: body.email ?? null,
      userIdToAdd: body.user_id ?? null,
      access: body.access,
    });
    return {
      participant: {
        id: participant.id,
        access: participant.access,
        can_sign_terms: participant.canSignTerms,
        can_sign_safe: participant.canSignSafe,
      },
      email_sent: participant.emailSent,
    };
  });

  app.post('/trades/:tradeId/messages', async (request) => {
    const actor = principal(request);
    const params = parseParams(tradeParamsSchema, request.params);
    const body = parseBody(tradeMessageSchema, request.body);
    const message = await workspaceService.postMessage(actor.userId, params.tradeId, body.body);
    return { message_id: message.id };
  });

  app.post('/trades/:tradeId/documents', async (request) => {
    const actor = principal(request);
    const params = parseParams(tradeParamsSchema, request.params);
    const body = parseBody(tradeDocumentSchema, request.body);
    const document = await workspaceService.attachDocument(actor.userId, params.tradeId, {
      name: body.name,
      mediaType: body.media_type,
      sizeBytes: body.size_bytes,
      milestoneId: body.milestone_id ?? null,
    });
    return { document_id: document.id, milestone_id: document.milestoneId };
  });

  app.post('/trades/:tradeId/documents/uploads', async (request) => {
    const actor = principal(request);
    const params = parseParams(tradeParamsSchema, request.params);
    const body = parseBody(tradeDocumentUploadSchema, request.body);
    const requested = await tradeDocumentService.requestUpload(actor.userId, params.tradeId, {
      name: body.name,
      mediaType: body.media_type,
      sizeBytes: body.size_bytes,
      sha256: body.sha256,
      milestoneId: body.milestone_id ?? null,
    });
    return {
      document: documentView(requested.document),
      upload: {
        method: requested.upload.method,
        url: requested.upload.url,
        headers: requested.upload.headers,
        expires_at: requested.upload.expiresAt.toISOString(),
      },
    };
  });

  app.post('/trades/:tradeId/documents/:documentId/complete', async (request) => {
    const actor = principal(request);
    const params = parseParams(tradeDocumentParamsSchema, request.params);
    const stored = await tradeDocumentService.completeUpload(actor.userId, params.tradeId, params.documentId);
    return { document: documentView(stored) };
  });

  app.get('/trades/:tradeId/documents/:documentId/download', async (request) => {
    const actor = principal(request);
    const params = parseParams(tradeDocumentParamsSchema, request.params);
    const issued = await tradeDocumentService.downloadTarget(actor.userId, params.tradeId, params.documentId);
    return {
      document: documentView(issued.document),
      download: { url: issued.target.url, expires_at: issued.target.expiresAt.toISOString() },
    };
  });

  app.post('/trades/:tradeId/signatures', async (request) => {
    const actor = principal(request);
    const params = parseParams(tradeParamsSchema, request.params);
    const body = parseBody(tradeSignatureSchema, request.body);
    return workspaceService.signTerms(actor.userId, params.tradeId, body.terms_version_id);
  });

  app.post('/trades/:tradeId/terms', async (request) => {
    const actor = principal(request);
    const params = parseParams(tradeParamsSchema, request.params);
    const body = parseBody(termsRevisionSchema, request.body);
    return workspaceService.proposeTerms(actor.userId, params.tradeId, {
      note: body.note,
      goods: body.goods,
      usdCents: body.usd_cents,
      reviewerName: body.reviewer_name,
      fundingDeadline: body.funding_deadline ?? null,
      performanceDeadline: body.performance_deadline ?? null,
      milestones: body.milestones.map((milestone) => ({
        title: milestone.title,
        usdCents: milestone.usd_cents,
        evidenceKind: milestone.evidence_kind,
        disputeWindowDays: milestone.dispute_window_days,
      })),
    });
  });

  app.post('/trades/:tradeId/funding-record', async (request) => {
    const actor = principal(request);
    const params = parseParams(tradeParamsSchema, request.params);
    const body = parseBody(fundingRecordSchema, request.body);
    return workspaceService.recordFunding(actor.userId, params.tradeId, body.amount_cents);
  });

  app.post('/trades/:tradeId/ramp-records', async (request) => {
    const actor = principal(request);
    const params = parseParams(tradeParamsSchema, request.params);
    const body = parseBody(rampRecordSchema, request.body);
    return workspaceService.recordRamp(actor.userId, params.tradeId, body.amount_cents);
  });

  app.post('/trades/:tradeId/ramp-withdrawals', async (request) => {
    const actor = principal(request);
    const params = parseParams(tradeParamsSchema, request.params);
    return workspaceService.rejectRampCapability(actor.userId, params.tradeId, 'withdrawal');
  });

  app.post('/trades/:tradeId/ramp-onboarding', async (request) => {
    const actor = principal(request);
    const params = parseParams(tradeParamsSchema, request.params);
    return workspaceService.rejectRampCapability(actor.userId, params.tradeId, 'embedded_onboarding');
  });

  app.post('/trades/:tradeId/ramp-nddid', async (request) => {
    const actor = principal(request);
    const params = parseParams(tradeParamsSchema, request.params);
    return workspaceService.rejectRampCapability(actor.userId, params.tradeId, 'nddid_allowlist');
  });

  app.post('/trades/:tradeId/safe-signers', async (request) => {
    const actor = principal(request);
    const params = parseParams(tradeParamsSchema, request.params);
    const body = parseBody(safeSignerSchema, request.body);
    return workspaceService.recordSafeSigners(actor.userId, params.tradeId, body.owners);
  });

  app.post('/trades/:tradeId/safe', async (request) => {
    const actor = principal(request);
    const params = parseParams(tradeParamsSchema, request.params);
    const prepared = await workspaceService.tradeSafeDeployment(actor.userId, params.tradeId);
    const result = prepared.safeId
      ? await safeService.deploymentFor({ userId: actor.userId, accountId: prepared.accountId, safeId: prepared.safeId })
      : await safeService.createSafe({
          userId: actor.userId,
          accountId: prepared.accountId,
          kind: 'trade',
          owners: prepared.owners,
          threshold: 2,
        });
    if (!prepared.safeId) {
      await workspaceService.attachRecordedSafe(params.tradeId, result.safe.id);
    }
    return {
      safe_id: result.safe.id,
      terms_version_id: prepared.termsVersionId,
      address: result.safe.predictedAddress,
      deployment_status: result.safe.deploymentStatus,
      deployed: result.safe.deploymentStatus === 'deployed',
      deployment: deploymentCallView(result.deployment),
    };
  });

  app.post('/trades/:tradeId/safe/deployment', async (request) => {
    const actor = principal(request);
    const params = parseParams(tradeParamsSchema, request.params);
    const body = parseBody(deploymentRecordSchema, request.body);
    const prepared = await workspaceService.tradeSafeDeployment(actor.userId, params.tradeId);
    if (!prepared.safeId) {
      throw new AppError('safe_not_prepared', 'Prepare the trade Safe before recording its deployment.', 409);
    }
    const recorded = await safeService.recordDeployment({
      userId: actor.userId,
      accountId: prepared.accountId,
      safeId: prepared.safeId,
      txHash: body.tx_hash,
    });
    return {
      safe_id: recorded.safe.id,
      deployment_status: recorded.safe.deploymentStatus,
      deployed: recorded.safe.deploymentStatus === 'deployed',
    };
  });

  app.post('/trades/:tradeId/direct-funding/call', async (request) => {
    const actor = principal(request);
    const params = parseParams(tradeParamsSchema, request.params);
    const body = parseBody(directFundingCallSchema, request.body);
    return tradeDirectFundingService.prepareCall(actor.userId, params.tradeId, {
      fromAddress: body.from_address,
      usdCents: body.usd_cents,
    });
  });

  app.post('/trades/:tradeId/direct-funding', async (request) => {
    const actor = principal(request);
    const params = parseParams(tradeParamsSchema, request.params);
    const body = parseBody(directFundingReportSchema, request.body);
    const record = await tradeDirectFundingService.report(actor.userId, params.tradeId, {
      txHash: body.tx_hash,
      fromAddress: body.from_address,
      usdCents: body.usd_cents,
    });
    return { funding: directFundingView(record) };
  });

  app.post('/trades/:tradeId/disputes', async (request) => {
    const actor = principal(request);
    const params = parseParams(tradeParamsSchema, request.params);
    const body = parseBody(disputeSchema, request.body);
    return workspaceService.raiseDispute(actor.userId, params.tradeId, body.reason);
  });

  app.post('/trades/:tradeId/freeze-lift', async (request) => {
    const actor = principal(request);
    const params = parseParams(tradeParamsSchema, request.params);
    return workspaceService.liftFreeze(actor.userId, params.tradeId);
  });

  app.post('/trades/:tradeId/arbitrator', async (request) => {
    const actor = principal(request);
    const params = parseParams(tradeParamsSchema, request.params);
    const body = parseBody(arbitratorSchema, request.body);
    return workspaceService.authorizeArbitrator(actor.userId, params.tradeId, body.user_id);
  });

  app.post('/trades/:tradeId/ruling', async (request) => {
    const actor = principal(request);
    const params = parseParams(tradeParamsSchema, request.params);
    return workspaceService.recordRuling(actor.userId, params.tradeId);
  });

  app.post('/trades/:tradeId/settlement-proposals', async (request) => {
    const actor = principal(request);
    const params = parseParams(tradeParamsSchema, request.params);
    const body = parseBody(settlementProposalSchema, request.body);
    return workspaceService.createSettlementProposal({
      userId: actor.userId,
      tradeId: params.tradeId,
      kind: body.kind,
      milestoneId: body.milestone_id ?? null,
    });
  });

  app.put('/trades/:tradeId/catalogue', async (request) => {
    const actor = principal(request);
    const params = parseParams(tradeParamsSchema, request.params);
    const body = parseBody(catalogueShapeSchema, request.body);
    const catalogue = await tradeScheduleService.saveShape(actor.userId, params.tradeId, {
      template: body.template,
      custodyRoute: body.custody_route,
      custodyHolder: body.custody_holder,
      financed: body.financed,
      includeConditional: body.include_conditional,
      modules: body.modules,
      arbiterName: body.arbiter_name,
      arbiterEmail: body.arbiter_email,
      legs: body.legs,
    });
    return { catalogue };
  });

  app.post('/trades/:tradeId/catalogue/checks', async (request) => {
    const actor = principal(request);
    const params = parseParams(tradeParamsSchema, request.params);
    const body = parseBody(reconciliationCheckSchema, request.body);
    const catalogue = await tradeScheduleService.setCheck(actor.userId, params.tradeId, {
      checkId: body.check_id,
      status: body.status,
      note: body.note ?? '',
    });
    return { catalogue };
  });

  app.post('/trades/:tradeId/catalogue/sign', async (request) => {
    const actor = principal(request);
    const params = parseParams(tradeParamsSchema, request.params);
    const catalogue = await tradeScheduleService.sign(actor.userId, params.tradeId);
    return { catalogue };
  });

  app.post('/trades/:tradeId/catalogue/gates/:gateId/result', async (request) => {
    const actor = principal(request);
    const params = parseParams(scheduleGateParamsSchema, request.params);
    const body = parseBody(gateResultSchema, request.body);
    const catalogue = await tradeScheduleService.recordResult(actor.userId, params.tradeId, params.gateId, {
      result: body.result,
      note: body.note ?? '',
    });
    return { catalogue };
  });

  app.post('/trades/:tradeId/catalogue/gates/:gateId/objection', async (request) => {
    const actor = principal(request);
    const params = parseParams(scheduleGateParamsSchema, request.params);
    const body = parseBody(gateObjectionSchema, request.body);
    const catalogue = await tradeScheduleService.openObjection(actor.userId, params.tradeId, params.gateId, body.note);
    return { catalogue };
  });

  app.post('/trades/:tradeId/catalogue/gates/:gateId/direction', async (request) => {
    const actor = principal(request);
    const params = parseParams(scheduleGateParamsSchema, request.params);
    const body = parseBody(gateDirectionSchema, request.body);
    const catalogue = await tradeScheduleService.recordDirection(actor.userId, params.tradeId, params.gateId, {
      direction: body.direction,
      note: body.note ?? '',
      usdCents: body.usd_cents,
    });
    return { catalogue };
  });

  app.post('/trades/:tradeId/catalogue/gates/:gateId/evidence', async (request) => {
    const actor = principal(request);
    const params = parseParams(scheduleGateParamsSchema, request.params);
    const body = parseBody(gateEvidenceSchema, request.body);
    const catalogue = await tradeScheduleService.attachEvidence(actor.userId, params.tradeId, params.gateId, body.document_id);
    return { catalogue };
  });

  app.post('/trades/:tradeId/private-finance', async (request) => {
    const actor = principal(request);
    const params = parseParams(tradeParamsSchema, request.params);
    const body = parseBody(privateFinanceSchema, request.body);
    await workspaceService.recordPrivateFinance({
      userId: actor.userId,
      integratorId: actor.integratorId,
      tradeId: params.tradeId,
      accountId: body.account_id,
      kind: body.kind,
      payload: body.payload,
    });
    return { recorded: true };
  });
};
