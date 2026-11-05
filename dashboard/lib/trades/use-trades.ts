'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

import { getTradeFile, putTradeFile } from './files';
import {
  addTradeParticipant,
  agreeToLiftFreeze,
  attachGuestDocuments,
  assignEarlyPayment,
  attachEvidence,
  createTrade,
  fundingDatePassed,
  noteBookFunding,
  passDisputeCap,
  passDisputeWindow,
  performanceDatePassed,
  proposeAgreement,
  proposeTermsChange,
  raiseDispute,
  recordFunding,
  recordReviewerFee,
  recordRuling,
  releaseMilestone,
  removeDocument,
  requestBridge,
  requestFactoring,
  sendGuestText,
  sendText,
  shareDocuments,
  signAgreement,
  signTerms,
  MAX_DOCUMENT_BYTES,
  type DisputeWindowDays,
  type DocumentKind,
  type EvidenceKind,
  type FeeBearer,
  type FundingSource,
  type PendingAgreement,
  type ReviewerKind,
  type RulingKind,
  type TenorDays,
  type TradeRecord,
  type TradeResult,
  type TradeRole,
} from './model';
import { createId, insertSampleTrade, loadTrades, removeStoredFile, saveTrades } from './store';

export function useTradeStore() {
  const [trades, setTrades] = useState<TradeRecord[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const tradesRef = useRef<TradeRecord[]>([]);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const loaded = await loadTrades();
        if (cancelled) {
          return;
        }
        tradesRef.current = loaded;
        setTrades(loaded);
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Could not open trades.');
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const commit = useCallback((next: TradeRecord[]) => {
    tradesRef.current = next;
    setTrades(next);
    saveTrades(next);
  }, []);

  const replace = useCallback(
    (tradeId: string, result: TradeResult): boolean => {
      if (!result.ok) {
        setError(result.error);
        return false;
      }
      const next = tradesRef.current.map((trade) => (trade.id === tradeId ? result.record : trade));
      setError(null);
      commit(next);
      return true;
    },
    [commit],
  );

  const clearError = useCallback(() => setError(null), []);

  const startTrade = useCallback(
    (input: {
      reference: string;
      goods: string;
      amountCents: string;
      yourRole: TradeRole;
      counterpartyName: string;
      reviewerName: string;
      reviewerKind: ReviewerKind;
      feeBearer: FeeBearer;
      fundingDeadline: string;
      performanceDeadline: string;
      milestones: { title: string; amountCents: string; evidenceKind: EvidenceKind; disputeWindowDays: DisputeWindowDays }[];
    }): string | null => {
      const result = createTrade({
        id: createId(),
        reference: input.reference,
        goods: input.goods,
        amountCents: input.amountCents,
        yourRole: input.yourRole,
        counterpartyName: input.counterpartyName,
        reviewerName: input.reviewerName,
        reviewerKind: input.reviewerKind,
        feeBearer: input.feeBearer,
        fundingDeadline: input.fundingDeadline,
        performanceDeadline: input.performanceDeadline,
        milestones: input.milestones.map((milestone) => ({
          id: createId(),
          title: milestone.title,
          amountCents: milestone.amountCents,
          evidenceKind: milestone.evidenceKind,
          disputeWindowDays: milestone.disputeWindowDays,
        })),
        now: new Date().toISOString(),
      });
      if (!result.ok) {
        setError(result.error);
        return null;
      }
      setError(null);
      commit([result.record, ...tradesRef.current]);
      return result.record.id;
    },
    [commit],
  );

  const send = useCallback(
    (tradeId: string, role: TradeRole, body: string) => {
      const record = tradesRef.current.find((trade) => trade.id === tradeId);
      if (!record) {
        setError('This trade is not in this browser.');
        return false;
      }
      return replace(
        tradeId,
        sendText(record, { role, body, id: createId(), now: new Date().toISOString() }),
      );
    },
    [replace],
  );

  const shareFiles = useCallback(
    async (tradeId: string, role: TradeRole, pending: { file: File; kind: DocumentKind; milestoneId?: string | null }[]) => {
      const record = tradesRef.current.find((trade) => trade.id === tradeId);
      if (!record) {
        setError('This trade is not in this browser.');
        return false;
      }
      const tooBig = pending.find((item) => item.file.size > MAX_DOCUMENT_BYTES);
      if (tooBig) {
        setError(`${tooBig.file.name} is larger than 8MB.`);
        return false;
      }
      const specs = pending.map((item) => ({
        id: createId(),
        messageId: createId(),
        systemMessageId: createId(),
        name: item.file.name,
        kind: item.kind,
        mediaType: item.file.type || 'application/octet-stream',
        sizeBytes: item.file.size,
        milestoneId: item.milestoneId ?? null,
        file: item.file,
      }));
      try {
        for (const spec of specs) {
          await putTradeFile(spec.id, spec.file);
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Could not store that file in this browser.');
        return false;
      }
      const saved = replace(
        tradeId,
        shareDocuments(
          record,
          role,
          specs.map((spec) => ({
            id: spec.id,
            messageId: spec.messageId,
            systemMessageId: spec.systemMessageId,
            name: spec.name,
            kind: spec.kind,
            mediaType: spec.mediaType,
            sizeBytes: spec.sizeBytes,
            milestoneId: spec.milestoneId,
          })),
          new Date().toISOString(),
        ),
      );
      if (!saved) {
        await Promise.all(specs.map((spec) => removeStoredFile(spec.id).catch(() => undefined)));
      }
      return saved;
    },
    [replace],
  );

  const sendGuest = useCallback(
    (tradeId: string, participantId: string, body: string) => {
      const record = tradesRef.current.find((trade) => trade.id === tradeId);
      if (!record) {
        setError('This trade is not in this browser.');
        return false;
      }
      return replace(
        tradeId,
        sendGuestText(record, { participantId, body, id: createId(), now: new Date().toISOString() }),
      );
    },
    [replace],
  );

  const shareGuestFiles = useCallback(
    async (tradeId: string, participantId: string, pending: { file: File; kind: DocumentKind; milestoneId?: string | null }[]) => {
      const record = tradesRef.current.find((trade) => trade.id === tradeId);
      if (!record) {
        setError('This trade is not in this browser.');
        return false;
      }
      const person = record.participants.find((item) => item.id === participantId);
      if (!person || person.access !== 'view_message_attach') {
        setError('This guest can view and message. Attaching a document is a separate permission.');
        return false;
      }
      const tooBig = pending.find((item) => item.file.size > MAX_DOCUMENT_BYTES);
      if (tooBig) {
        setError(`${tooBig.file.name} is larger than 8MB.`);
        return false;
      }
      const specs = pending.map((item) => ({
        id: createId(),
        messageId: createId(),
        systemMessageId: createId(),
        name: item.file.name,
        kind: item.kind,
        mediaType: item.file.type || 'application/octet-stream',
        sizeBytes: item.file.size,
        milestoneId: item.milestoneId ?? null,
        file: item.file,
      }));
      try {
        for (const spec of specs) {
          await putTradeFile(spec.id, spec.file);
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Could not store that file in this browser.');
        return false;
      }
      const saved = replace(
        tradeId,
        attachGuestDocuments(
          record,
          participantId,
          specs.map((spec) => ({
            id: spec.id,
            messageId: spec.messageId,
            systemMessageId: spec.systemMessageId,
            name: spec.name,
            kind: spec.kind,
            mediaType: spec.mediaType,
            sizeBytes: spec.sizeBytes,
            milestoneId: spec.milestoneId,
          })),
          new Date().toISOString(),
        ),
      );
      if (!saved) {
        await Promise.all(specs.map((spec) => removeStoredFile(spec.id).catch(() => undefined)));
      }
      return saved;
    },
    [replace],
  );

  const removeFile = useCallback(
    async (tradeId: string, role: TradeRole, documentId: string) => {
      const record = tradesRef.current.find((trade) => trade.id === tradeId);
      if (!record) {
        setError('This trade is not in this browser.');
        return false;
      }
      const saved = replace(
        tradeId,
        removeDocument(record, role, documentId, createId(), new Date().toISOString()),
      );
      if (saved) {
        await removeStoredFile(documentId).catch(() => undefined);
      }
      return saved;
    },
    [replace],
  );

  const applyNow = useCallback(
    (tradeId: string, run: (record: TradeRecord, now: string) => TradeResult) => {
      const record = tradesRef.current.find((trade) => trade.id === tradeId);
      if (!record) {
        setError('This trade is not in this browser.');
        return false;
      }
      return replace(tradeId, run(record, new Date().toISOString()));
    },
    [replace],
  );

  const requestImporterBridge = useCallback(
    (tradeId: string, role: TradeRole, amountCents: string, tenorDays: TenorDays): string | null => {
      const record = tradesRef.current.find((trade) => trade.id === tradeId);
      if (!record) {
        const message = 'This trade is not in this browser.';
        setError(message);
        return message;
      }
      const result = requestBridge(record, role, { amountCents, tenorDays, now: new Date().toISOString() });
      if (!result.ok) {
        setError(result.error);
        return result.error;
      }
      setError(null);
      commit(tradesRef.current.map((trade) => (trade.id === tradeId ? result.record : trade)));
      return null;
    },
    [commit],
  );

  const requestExporterFactoring = useCallback(
    (
      tradeId: string,
      role: TradeRole,
      invoiceAmountCents: string,
      advanceAmountCents: string,
    ): string | null => {
      const record = tradesRef.current.find((trade) => trade.id === tradeId);
      if (!record) {
        const message = 'This trade is not in this browser.';
        setError(message);
        return message;
      }
      const result = requestFactoring(record, role, {
        invoiceAmountCents,
        advanceAmountCents,
        now: new Date().toISOString(),
      });
      if (!result.ok) {
        setError(result.error);
        return result.error;
      }
      setError(null);
      commit(tradesRef.current.map((trade) => (trade.id === tradeId ? result.record : trade)));
      return null;
    },
    [commit],
  );

  const openSample = useCallback(async (): Promise<string | null> => {
    const next = await insertSampleTrade(tradesRef.current);
    commit(next);
    return next.find((trade) => trade.id === 'trade-cocoa' || trade.reference === 'RH-24091')?.id ?? null;
  }, [commit]);

  return {
    trades,
    openSample,
    error,
    clearError,
    startTrade,
    send,
    sendGuest,
    shareFiles,
    shareGuestFiles,
    removeFile,
    signTerms: (tradeId: string, role: TradeRole) => applyNow(tradeId, (record, now) => signTerms(record, role, now)),
    proposeTermsChange: (tradeId: string, role: TradeRole, note: string) =>
      applyNow(tradeId, (record, now) => proposeTermsChange(record, role, note, now)),
    addParticipant: (
      tradeId: string,
      input: { name: string; organization: string; email: string | null; access: 'view_message' | 'view_message_attach' },
    ) =>
      applyNow(tradeId, (record, now) =>
        addTradeParticipant(record, { id: createId(), name: input.name, organization: input.organization, email: input.email, access: input.access, now }),
      ),
    agreeToLiftFreeze: (tradeId: string, role: TradeRole) =>
      applyNow(tradeId, (record, now) => agreeToLiftFreeze(record, role, now)),
    recordPayment: (tradeId: string, role: TradeRole, amountCents: string, source: FundingSource) =>
      applyNow(tradeId, (record, now) => recordFunding(record, role, { id: createId(), amountCents, source, now })),
    passFundingDate: (tradeId: string) =>
      applyNow(tradeId, (record, now) => fundingDatePassed(record, createId(), now)),
    recordEvidence: (tradeId: string, milestoneId: string) =>
      applyNow(tradeId, (record, now) => attachEvidence(record, milestoneId, createId(), now)),
    passWindow: (tradeId: string, milestoneId: string) =>
      applyNow(tradeId, (record, now) => passDisputeWindow(record, milestoneId, createId(), now)),
    releaseMilestone: (tradeId: string, milestoneId: string) =>
      applyNow(tradeId, (record, now) => releaseMilestone(record, milestoneId, createId(), now)),
    raiseDispute: (tradeId: string, role: TradeRole, milestoneId: string, reason: string) =>
      applyNow(tradeId, (record, now) => raiseDispute(record, role, milestoneId, reason, createId(), now)),
    recordReviewerFee: (tradeId: string, role: TradeRole, milestoneId: string) =>
      applyNow(tradeId, (record, now) => recordReviewerFee(record, role, milestoneId, now)),
    recordRuling: (tradeId: string, milestoneId: string, ruling: RulingKind, supplierShareBps: number | null) =>
      applyNow(tradeId, (record, now) => recordRuling(record, milestoneId, ruling, supplierShareBps, createId(), now)),
    passDisputeCap: (tradeId: string, milestoneId: string) =>
      applyNow(tradeId, (record, now) => passDisputeCap(record, milestoneId, createId(), now)),
    passPerformanceDate: (tradeId: string) =>
      applyNow(tradeId, (record, now) => performanceDatePassed(record, createId(), now)),
    proposeAgreement: (
      tradeId: string,
      role: TradeRole,
      kind: PendingAgreement['kind'],
      extra?: { performanceDate?: string; supplierShareBps?: number },
    ) =>
      applyNow(tradeId, (record, now) =>
        proposeAgreement(record, role, { kind, performanceDate: extra?.performanceDate, supplierShareBps: extra?.supplierShareBps, now }),
      ),
    signAgreement: (tradeId: string, role: TradeRole) =>
      applyNow(tradeId, (record, now) => signAgreement(record, role, now)),
    noteBookFunding: (tradeId: string, role: TradeRole) =>
      applyNow(tradeId, (record) => noteBookFunding(record, role)),
    assignEarlyPayment: (tradeId: string, role: TradeRole, milestoneIds: string[]) =>
      applyNow(tradeId, (record) => assignEarlyPayment(record, role, milestoneIds)),
    requestImporterBridge,
    requestExporterFactoring,
    getFile: getTradeFile,
  };
}
