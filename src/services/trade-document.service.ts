import { randomUUID } from 'node:crypto';

import type { DocumentStorageProvider } from '../adapters/contracts/document-storage.provider.js';
import { documentStorage } from '../adapters/storage/index.js';
import { config } from '../config/index.js';
import { workspacesRepo, type TradeDocumentRecord } from '../db/repositories/workspaces.repo.js';
import { canAttachTradeDocument } from '../domain/workspaces.js';
import { AppError } from '../errors/app.error.js';
import { auditService, type RecordAuditInput } from './audit.service.js';
import { workspaceService } from './workspace.service.js';

const SHA256_HEX = /^[0-9a-f]{64}$/;

export interface TradeDocumentServiceDeps {
  storage: () => DocumentStorageProvider | null;
  audit: { record(input: RecordAuditInput): Promise<unknown> };
  maxBytes: () => number;
}

function storageKey(tradeId: string, documentId: string): string {
  return `trades/${tradeId}/${documentId}`;
}

export function documentView(document: TradeDocumentRecord) {
  return {
    id: document.id,
    name: document.name,
    milestone_id: document.milestoneId,
    media_type: document.mediaType,
    size_bytes: document.sizeBytes,
    sha256: document.sha256,
    stored: document.storageStatus === 'stored',
    added_at: document.createdAt,
  };
}

export function createTradeDocumentService(deps: TradeDocumentServiceDeps) {
  function requireStorage(): DocumentStorageProvider {
    const storage = deps.storage();
    if (!storage) {
      throw new AppError(
        'document_storage_unavailable',
        'Document storage is not configured on this environment, so the file was not uploaded.',
        503,
      );
    }
    return storage;
  }

  async function requireAttachableTrade(userId: string, tradeId: string) {
    const trade = await workspacesRepo.findTrade(tradeId);
    if (!trade) throw new AppError('trade_not_found', 'Trade not found', 404);
    const access = await workspaceService.accessFor(userId, trade);
    if (!canAttachTradeDocument(access)) {
      throw new AppError('trade_access_denied', 'This guest can view and message. Attaching a document is a separate permission.', 403);
    }
    return trade;
  }

  return {
    /** Records a pending document and returns the one upload URL bound to its size and hash. */
    async requestUpload(userId: string, tradeId: string, input: {
      name: string;
      mediaType: string;
      sizeBytes: number;
      sha256: string;
      milestoneId: string | null;
    }) {
      const storage = requireStorage();
      const trade = await requireAttachableTrade(userId, tradeId);
      const sha256 = input.sha256.toLowerCase();
      if (!SHA256_HEX.test(sha256)) {
        throw new AppError('document_hash_invalid', 'The SHA-256 must be 64 hex characters.', 400);
      }
      if (!Number.isSafeInteger(input.sizeBytes) || input.sizeBytes < 1 || input.sizeBytes > deps.maxBytes()) {
        throw new AppError('document_too_large', `A document can be at most ${deps.maxBytes()} bytes.`, 400);
      }
      if (input.milestoneId) {
        const milestones = await workspacesRepo.listMilestones(trade.id);
        if (!milestones.some((milestone) => milestone.id === input.milestoneId)) {
          throw new AppError('milestone_not_found', 'That milestone is not part of this trade.', 400);
        }
      }
      const id = randomUUID();
      const key = storageKey(trade.id, id);
      const document = await workspacesRepo.insertPendingDocument({
        id,
        tradeId: trade.id,
        milestoneId: input.milestoneId,
        name: input.name,
        mediaType: input.mediaType,
        sizeBytes: input.sizeBytes,
        addedByUserId: userId,
        storageProvider: storage.id,
        storageKey: key,
        sha256,
      });
      const upload = await storage.createUploadTarget({
        key,
        mediaType: input.mediaType,
        sizeBytes: input.sizeBytes,
        sha256Hex: sha256,
      });
      return { document, upload };
    },

    /**
     * Counts the document as attached only after storage reports an object of
     * the declared size and SHA-256. Calling it again after success is a no-op.
     */
    async completeUpload(userId: string, tradeId: string, documentId: string) {
      const storage = requireStorage();
      const trade = await requireAttachableTrade(userId, tradeId);
      const document = await workspacesRepo.findDocument(trade.id, documentId);
      if (!document || document.addedByUserId !== userId) {
        throw new AppError('document_not_found', 'Document not found', 404);
      }
      if (document.storageStatus === 'stored') return document;
      if (document.storageStatus !== 'pending_upload' || !document.storageKey || !document.sha256) {
        throw new AppError('document_not_pending', 'This document is not waiting for an upload.', 409);
      }
      if (document.storageProvider !== storage.id) {
        throw new AppError('document_storage_mismatch', 'This upload was started on a different storage provider.', 409);
      }
      const snapshot = await storage.inspect(document.storageKey);
      if (!snapshot) {
        throw new AppError('document_not_uploaded', 'The file has not reached storage yet.', 409);
      }
      if (snapshot.sizeBytes !== document.sizeBytes || snapshot.sha256Hex !== document.sha256) {
        throw new AppError('document_hash_mismatch', 'The stored file does not match the declared size and SHA-256, so it was not attached.', 409);
      }
      const stored = await workspacesRepo.markDocumentStored(document.id);
      if (!stored) {
        const current = await workspacesRepo.findDocument(trade.id, document.id);
        if (current?.storageStatus === 'stored') return current;
        throw new AppError('document_not_pending', 'This document is not waiting for an upload.', 409);
      }
      await workspacesRepo.insertActivity(
        trade.id,
        `${stored.name} was attached with SHA-256 ${stored.sha256}. An attachment is not a signature.`,
      );
      await deps.audit.record({
        actorType: 'user',
        actorId: userId,
        action: 'trade.document_stored',
        resourceType: 'trade_document',
        resourceId: stored.id,
        changes: { trade_id: trade.id, sha256: stored.sha256, size_bytes: stored.sizeBytes, provider: stored.storageProvider },
      });
      return stored;
    },

    async downloadTarget(userId: string, tradeId: string, documentId: string) {
      const storage = requireStorage();
      const trade = await workspaceService.requireReadableTrade(userId, tradeId);
      const document = await workspacesRepo.findDocument(trade.id, documentId);
      if (!document || document.storageStatus === 'pending_upload') {
        throw new AppError('document_not_found', 'Document not found', 404);
      }
      if (document.storageStatus !== 'stored' || !document.storageKey) {
        throw new AppError('document_not_stored', 'Only the document name was recorded for this file. The file bytes are not stored.', 409);
      }
      if (document.storageProvider !== storage.id) {
        throw new AppError('document_storage_mismatch', 'This document is kept on a different storage provider.', 409);
      }
      const target = await storage.createDownloadTarget({
        key: document.storageKey,
        fileName: document.name,
        mediaType: document.mediaType,
      });
      await deps.audit.record({
        actorType: 'user',
        actorId: userId,
        action: 'trade.document_download_issued',
        resourceType: 'trade_document',
        resourceId: document.id,
        changes: { trade_id: trade.id },
      });
      return { document, target };
    },
  };
}

export const tradeDocumentService = createTradeDocumentService({
  storage: documentStorage,
  audit: auditService,
  maxBytes: () => config.DOCUMENT_MAX_BYTES,
});
