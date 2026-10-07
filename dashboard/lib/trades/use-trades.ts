'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

import { getTradeFile, putTradeFile } from './files';
import {
  createTrade,
  markFunded,
  markRefunded,
  markReleased,
  MAX_DOCUMENT_BYTES,
  removeDocument,
  requestBridge,
  requestFactoring,
  sendText,
  shareDocuments,
  signMilestone,
  type DocumentKind,
  type TenorDays,
  type TradeRecord,
  type TradeResult,
  type TradeRole,
} from './model';
import { createId, loadTrades, removeStoredFile, saveTrades } from './store';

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
      fundingDeadline: string;
      performanceDeadline: string;
      milestones: { title: string; amountCents: string }[];
    }): string | null => {
      const result = createTrade({
        id: createId(),
        reference: input.reference,
        goods: input.goods,
        amountCents: input.amountCents,
        yourRole: input.yourRole,
        counterpartyName: input.counterpartyName,
        reviewerName: input.reviewerName,
        fundingDeadline: input.fundingDeadline,
        performanceDeadline: input.performanceDeadline,
        milestones: input.milestones.map((milestone) => ({
          id: createId(),
          title: milestone.title,
          amountCents: milestone.amountCents,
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
    async (tradeId: string, role: TradeRole, pending: { file: File; kind: DocumentKind }[]) => {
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

  const sign = useCallback(
    (tradeId: string, role: TradeRole, milestoneId: string) => {
      const record = tradesRef.current.find((trade) => trade.id === tradeId);
      if (!record) {
        setError('This trade is not in this browser.');
        return false;
      }
      return replace(
        tradeId,
        signMilestone(record, role, milestoneId, createId(), new Date().toISOString()),
      );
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

  const recordEscrow = useCallback(
    (tradeId: string, apply: (record: TradeRecord) => TradeResult) => {
      const record = tradesRef.current.find((trade) => trade.id === tradeId);
      if (!record) {
        setError('This trade is not in this browser.');
        return;
      }
      replace(tradeId, apply(record));
    },
    [replace],
  );

  const recordFunded = useCallback(
    (tradeId: string, role: TradeRole) => {
      recordEscrow(tradeId, (record) => markFunded(record, role));
    },
    [recordEscrow],
  );

  const recordReleased = useCallback(
    (tradeId: string) => {
      recordEscrow(tradeId, (record) => markReleased(record));
    },
    [recordEscrow],
  );

  const recordRefunded = useCallback(
    (tradeId: string) => {
      recordEscrow(tradeId, (record) => markRefunded(record));
    },
    [recordEscrow],
  );

  return {
    trades,
    error,
    clearError,
    startTrade,
    send,
    shareFiles,
    removeFile,
    sign,
    recordFunded,
    recordReleased,
    recordRefunded,
    requestImporterBridge,
    requestExporterFactoring,
    getFile: getTradeFile,
  };
}
