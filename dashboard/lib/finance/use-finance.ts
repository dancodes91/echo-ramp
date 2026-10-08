'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

import {
  approvePayable,
  markDuePassed,
  markShipped,
  openLinkedDraw,
  recordCollection,
  recordDefault,
  recordDraw,
  requestFacility,
  tickCheck,
  type CheckKey,
  type DealPhase,
  type FinanceBook,
  type FinanceResult,
  type FinanceTenor,
} from './model';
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
    (input: { ledgerId: string; phase: DealPhase; advanceCents: string; dueOn: string; tenorDays?: FinanceTenor }): string | null => {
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

  const tick = useCallback(
    (facilityId: string, key: CheckKey): string | null => {
      const current = bookRef.current;
      if (!current) {
        return 'Finance is still loading.';
      }
      return apply(tickCheck(current, facilityId, key, new Date().toISOString()));
    },
    [apply],
  );

  const draw = useCallback(
    (facilityId: string): string | null => {
      const current = bookRef.current;
      if (!current) {
        return 'Finance is still loading.';
      }
      return apply(recordDraw(current, facilityId, new Date().toISOString()));
    },
    [apply],
  );

  const collect = useCallback(
    (facilityId: string, amountCents: string): string | null => {
      const current = bookRef.current;
      if (!current) {
        return 'Finance is still loading.';
      }
      return apply(recordCollection(current, facilityId, amountCents, new Date().toISOString()));
    },
    [apply],
  );

  const passDue = useCallback(
    (facilityId: string): string | null => {
      const current = bookRef.current;
      if (!current) {
        return 'Finance is still loading.';
      }
      return apply(markDuePassed(current, facilityId, new Date().toISOString()));
    },
    [apply],
  );

  const markDefault = useCallback(
    (facilityId: string): string | null => {
      const current = bookRef.current;
      if (!current) {
        return 'Finance is still loading.';
      }
      return apply(recordDefault(current, facilityId, new Date().toISOString()));
    },
    [apply],
  );

  const ship = useCallback(
    (facilityId: string): string | null => {
      const current = bookRef.current;
      if (!current) {
        return 'Finance is still loading.';
      }
      return apply(markShipped(current, facilityId, new Date().toISOString()));
    },
    [apply],
  );

  const openLinked = useCallback(
    (input: {
      phase: 'debtor_early' | 'escrow_early';
      counterpartyName: string;
      amountCents: string;
      tradeId: string;
      dueOn: string;
    }): string | null => {
      const current = bookRef.current;
      if (!current) {
        return 'Finance is still loading.';
      }
      return apply(
        openLinkedDraw(current, {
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

  return { book, error, clearError, requestDraw, approveInvoice, tick, draw, collect, passDue, markDefault, ship, openLinked };
}
