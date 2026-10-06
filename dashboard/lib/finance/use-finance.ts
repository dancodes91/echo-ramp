'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

import { approvePayable, requestFacility, type DealPhase, type FinanceBook, type FinanceResult } from './model';
import { createFinanceId, loadFinanceBook, writeFinanceBook } from './store';

export function useFinanceStore() {
  const [book, setBook] = useState<FinanceBook | null>(null);
  const [error, setError] = useState<string | null>(null);
  const bookRef = useRef<FinanceBook | null>(null);

  useEffect(() => {
    const loaded = loadFinanceBook();
    bookRef.current = loaded;
    setBook(loaded);
  }, []);

  const commit = useCallback((next: FinanceBook) => {
    bookRef.current = next;
    setBook(next);
    writeFinanceBook(next);
  }, []);

  const apply = useCallback(
    (result: FinanceResult): string | null => {
      if (!result.ok) {
        setError(result.error);
        return result.error;
      }
      setError(null);
      commit(result.book);
      return null;
    },
    [commit],
  );

  const clearError = useCallback(() => setError(null), []);

  const requestDraw = useCallback(
    (input: { ledgerId: string; phase: DealPhase; advanceCents: string; dueOn: string }): string | null => {
      const current = bookRef.current;
      if (!current) {
        return 'Finance is still loading.';
      }
      return apply(
        requestFacility(current, {
          ...input,
          id: createFinanceId(),
          now: new Date().toISOString(),
        }),
      );
    },
    [apply],
  );

  const approveInvoice = useCallback(
    (input: { supplierName: string; reference: string; invoiceCents: string; dueOn: string }): string | null => {
      const current = bookRef.current;
      if (!current) {
        return 'Finance is still loading.';
      }
      return apply(
        approvePayable(current, {
          ...input,
          id: createFinanceId(),
          now: new Date().toISOString(),
        }),
      );
    },
    [apply],
  );

  return { book, error, clearError, requestDraw, approveInvoice };
}
