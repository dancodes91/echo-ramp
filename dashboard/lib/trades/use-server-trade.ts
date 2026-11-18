'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

import { usePlatform } from '@/components/platform/PlatformProvider';
import {
  addServerTradeParticipant,
  completeTradeDocumentUpload,
  createServerSettlementProposal,
  liftServerFreeze,
  PlatformApiError,
  postServerTradeDocument,
  postServerTradeMessage,
  proposeServerTerms,
  raiseServerDispute,
  readServerTrade,
  recordServerRuling,
  requestTradeDocumentUpload,
  signServerTerms,
  tradeDocumentDownload,
  type ServerTradeDetail,
} from '@/lib/platformApi';
import type { DocumentKind, FundingSource, RulingKind, TradeRecord, TradeRole } from '@/lib/trades/model';

import { recordFromServerTrade } from './server-record';

const DEMONSTRATION_ONLY = 'This action stays on the browser demonstration. A shared trade does not run it.';
const NOT_ESCROW_FUNDING = 'Fund the trade from the Safe panel on this trade. Escrow funding is a confirmed USDC transfer to the deployed trade Safe, not a recorded amount.';
const NAME_ONLY = 'Document storage is not configured on this environment, so only the file name was recorded. The bytes were not uploaded.';

async function sha256Hex(blob: Blob): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', await blob.arrayBuffer());
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

async function uploadFile(token: string, tradeId: string, file: File, milestoneId: string | null): Promise<void> {
  const mediaType = file.type || 'application/octet-stream';
  const requested = await requestTradeDocumentUpload(token, tradeId, {
    name: file.name,
    media_type: mediaType,
    size_bytes: file.size,
    sha256: await sha256Hex(file),
    milestone_id: milestoneId,
  });
  const put = await fetch(requested.upload.url, {
    method: requested.upload.method,
    headers: requested.upload.headers,
    body: file,
  });
  if (!put.ok) {
    throw new Error(`Storage refused ${file.name} (HTTP ${put.status}). It was not attached.`);
  }
  await completeTradeDocumentUpload(token, tradeId, requested.document.id);
}

export function isPersistentTradeId(tradeId: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(tradeId);
}

function messageFrom(caught: unknown, fallback: string): string {
  return caught instanceof Error ? caught.message : fallback;
}

export function useServerTrade(tradeId: string | null) {
  const { token } = usePlatform();
  const [trades, setTrades] = useState<TradeRecord[] | null>(tradeId ? null : []);
  const [error, setError] = useState<string | null>(null);
  const [viewerIsGuest, setViewerIsGuest] = useState(false);
  const [detail, setDetail] = useState<ServerTradeDetail | null>(null);
  const detailRef = useRef<ServerTradeDetail | null>(null);
  const tokenRef = useRef(token);
  tokenRef.current = token;

  const load = useCallback(async () => {
    if (!tradeId) {
      setTrades([]);
      return;
    }
    if (!tokenRef.current) {
      setTrades([]);
      setError('Sign in to open this shared trade.');
      return;
    }
    const response = await readServerTrade(tokenRef.current, tradeId);
    detailRef.current = response.trade;
    setDetail(response.trade);
    const mapped = recordFromServerTrade(response.trade);
    setViewerIsGuest(mapped.viewerIsGuest);
    setTrades([mapped.record]);
    setError(null);
  }, [tradeId]);

  useEffect(() => {
    if (!tradeId) {
      setTrades([]);
      setError(null);
      detailRef.current = null;
      setDetail(null);
      return;
    }
    let cancelled = false;
    void load().catch((caught: unknown) => {
      if (!cancelled) {
        setError(messageFrom(caught, 'This shared trade could not be opened.'));
        setTrades([]);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [load, tradeId]);

  const refresh = useCallback(async (): Promise<boolean> => {
    try {
      await load();
      return true;
    } catch (caught) {
      setError(messageFrom(caught, 'The shared trade could not be refreshed.'));
      return false;
    }
  }, [load]);

  const refuse = useCallback((text: string): false => {
    setError(text);
    return false;
  }, []);

  const latestTerms = () => detailRef.current?.terms_versions[detailRef.current.terms_versions.length - 1] ?? null;

  return {
    active: tradeId !== null,
    viewerIsGuest,
    trades,
    detail,
    refresh,
    error,
    clearError: () => setError(null),
    getFile: async (documentId: string): Promise<Blob | null> => {
      const stored = detailRef.current?.documents.find((document) => document.id === documentId);
      if (!tokenRef.current || !tradeId || !stored) return null;
      if (!stored.stored) {
        setError('Only the name of this document was recorded. The file bytes are not stored.');
        return null;
      }
      try {
        const issued = await tradeDocumentDownload(tokenRef.current, tradeId, documentId);
        const response = await fetch(issued.download.url);
        if (!response.ok) {
          throw new Error(`Storage refused the download (HTTP ${response.status}).`);
        }
        const blob = await response.blob();
        if (stored.sha256 && (await sha256Hex(blob)) !== stored.sha256) {
          throw new Error('The downloaded file does not match the SHA-256 recorded on this trade, so it was not opened.');
        }
        return blob;
      } catch (caught) {
        setError(messageFrom(caught, 'The document could not be downloaded.'));
        return null;
      }
    },
    send: async (_tradeId: string, _role: TradeRole, body: string) => {
      if (!tokenRef.current || !tradeId) return refuse('Sign in to post on this trade.');
      try {
        await postServerTradeMessage(tokenRef.current, tradeId, body);
        return refresh();
      } catch (caught) {
        return refuse(messageFrom(caught, 'The message was not posted.'));
      }
    },
    sendGuest: async (_tradeId: string, _participantId: string, _body: string) =>
      refuse('A guest posts from their own signed-in account. This preview cannot post for them.'),
    shareFiles: async (
      _tradeId: string,
      _role: TradeRole,
      pending: { file: File; kind: DocumentKind; milestoneId?: string | null }[],
    ) => {
      if (!tokenRef.current || !tradeId) return refuse('Sign in to attach a document.');
      let namesOnly = false;
      try {
        for (const item of pending) {
          try {
            await uploadFile(tokenRef.current, tradeId, item.file, item.milestoneId ?? null);
          } catch (caught) {
            if (!(caught instanceof PlatformApiError && caught.code === 'document_storage_unavailable')) throw caught;
            namesOnly = true;
            await postServerTradeDocument(tokenRef.current, tradeId, {
              name: item.file.name,
              media_type: item.file.type || 'application/octet-stream',
              size_bytes: item.file.size,
              milestone_id: item.milestoneId ?? null,
            });
          }
        }
        const refreshed = await refresh();
        if (namesOnly) setError(NAME_ONLY);
        return refreshed;
      } catch (caught) {
        return refuse(messageFrom(caught, 'The document was not attached.'));
      }
    },
    shareGuestFiles: async (
      _tradeId: string,
      _participantId: string,
      _pending: { file: File; kind: DocumentKind; milestoneId?: string | null }[],
    ) => refuse('A guest attaches a document from their own signed-in account.'),
    removeFile: async (_tradeId: string, _role: TradeRole, _documentId: string) =>
      refuse('A document on a shared trade stays on the record.'),
    signTerms: async (_tradeId: string, _role: TradeRole) => {
      const current = latestTerms();
      if (!tokenRef.current || !tradeId || !current) return refuse('There is no terms version to sign.');
      try {
        await signServerTerms(tokenRef.current, tradeId, current.id);
        return refresh();
      } catch (caught) {
        return refuse(messageFrom(caught, 'The commercial signature was not saved.'));
      }
    },
    proposeTermsChange: async (_tradeId: string, _role: TradeRole, note: string) => {
      const current = latestTerms();
      if (!tokenRef.current || !tradeId || !current) return refuse('There is no terms version to revise.');
      if (!note.trim()) return refuse('Write what should change.');
      try {
        await proposeServerTerms(tokenRef.current, tradeId, {
          note: note.trim(),
          goods: current.body.goods,
          usd_cents: current.body.usd_cents.split('.')[0] ?? current.body.usd_cents,
          reviewer_name: current.body.reviewer_name,
          funding_deadline: current.body.funding_deadline,
          performance_deadline: current.body.performance_deadline,
          milestones: current.body.milestones.map((milestone) => ({
            title: milestone.title,
            usd_cents: milestone.usd_cents.split('.')[0] ?? milestone.usd_cents,
            evidence_kind: milestone.evidence_kind,
            dispute_window_days: milestone.dispute_window_days === 14 ? 14 : 7,
          })),
        });
        return refresh();
      } catch (caught) {
        return refuse(messageFrom(caught, 'The new terms version was not saved.'));
      }
    },
    addParticipant: async (
      _tradeId: string,
      input: { name: string; organization: string; email: string | null; access: 'view_message' | 'view_message_attach' },
    ) => {
      if (!tokenRef.current || !tradeId) return refuse('Sign in to add a person.');
      if (!input.email) return refuse('A shared trade adds a guest by email address.');
      try {
        await addServerTradeParticipant(tokenRef.current, tradeId, {
          email: input.email,
          name: input.name,
          organization: input.organization,
          access: input.access,
        });
        return refresh();
      } catch (caught) {
        return refuse(messageFrom(caught, 'The person was not added.'));
      }
    },
    agreeToLiftFreeze: async (_tradeId: string, _role: TradeRole) => {
      if (!tokenRef.current || !tradeId) return refuse('Sign in to respond to the freeze.');
      try {
        await liftServerFreeze(tokenRef.current, tradeId);
        return refresh();
      } catch (caught) {
        return refuse(messageFrom(caught, 'The freeze response was not saved.'));
      }
    },
    recordPayment: async (_tradeId: string, _role: TradeRole, _amountCents: string, _source: FundingSource) =>
      refuse(NOT_ESCROW_FUNDING),
    releaseMilestone: async (_tradeId: string, milestoneId: string) => {
      if (!tokenRef.current || !tradeId) return refuse('Sign in to propose a release.');
      try {
        await createServerSettlementProposal(tokenRef.current, tradeId, {
          kind: 'release',
          milestone_id: milestoneId,
        });
        return refresh();
      } catch (caught) {
        return refuse(messageFrom(caught, 'The release proposal was not created.'));
      }
    },
    raiseDispute: async (_tradeId: string, _role: TradeRole, _milestoneId: string, reason: string) => {
      if (!tokenRef.current || !tradeId) return refuse('Sign in to raise a dispute.');
      try {
        await raiseServerDispute(tokenRef.current, tradeId, reason);
        return refresh();
      } catch (caught) {
        return refuse(messageFrom(caught, 'The dispute was not recorded.'));
      }
    },
    recordRuling: async (_tradeId: string, _milestoneId: string, _ruling: RulingKind, _supplierShareBps: number | null) => {
      if (!tokenRef.current || !tradeId) return refuse('Sign in to record a decision.');
      try {
        await recordServerRuling(tokenRef.current, tradeId);
        return refresh();
      } catch (caught) {
        return refuse(messageFrom(caught, 'The decision was not recorded.'));
      }
    },
    passFundingDate: async (_tradeId: string) => refuse(DEMONSTRATION_ONLY),
    passPerformanceDate: async (_tradeId: string) => refuse(DEMONSTRATION_ONLY),
    passWindow: async (_tradeId: string, _milestoneId: string) => refuse(DEMONSTRATION_ONLY),
    passDisputeCap: async (_tradeId: string, _milestoneId: string) => refuse(DEMONSTRATION_ONLY),
    recordEvidence: async (_tradeId: string, _milestoneId: string) =>
      refuse('Attach the document on this shared trade. Submitting evidence here does not open a review window or move funds.'),
    recordReviewerFee: async (_tradeId: string, _role: TradeRole, _milestoneId: string) => refuse(DEMONSTRATION_ONLY),
    proposeAgreement: async (
      _tradeId: string,
      _role: TradeRole,
      _kind: string,
      _extra?: { performanceDate?: string; supplierShareBps?: number },
    ) => refuse(DEMONSTRATION_ONLY),
    signAgreement: async (_tradeId: string, _role: TradeRole) => refuse(DEMONSTRATION_ONLY),
    noteBookFunding: (_tradeId: string, _role: TradeRole) => {
      setError(DEMONSTRATION_ONLY);
      return DEMONSTRATION_ONLY;
    },
    assignEarlyPayment: (_tradeId: string, _role: TradeRole, _milestoneIds: string[]) => {
      setError(DEMONSTRATION_ONLY);
      return DEMONSTRATION_ONLY;
    },
    requestImporterBridge: (_tradeId: string, _role: TradeRole, _amountCents: string, _tenorDays: number) => {
      setError(DEMONSTRATION_ONLY);
      return DEMONSTRATION_ONLY;
    },
    requestExporterFactoring: (_tradeId: string, _role: TradeRole, _invoiceAmountCents: string, _advanceAmountCents: string) => {
      setError(DEMONSTRATION_ONLY);
      return DEMONSTRATION_ONLY;
    },
  };
}
