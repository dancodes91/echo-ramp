import { useCallback, useEffect, useRef, useState } from 'react';

import { ApiClient, ApiClientError } from '../api/client.js';
import type { ClientSession } from '../types.js';

const BASE_INTERVAL_MS = 3000;
const MAX_INTERVAL_MS = 15000;

export function useSessionPoll(api: ApiClient | null, enabled: boolean) {
  const [session, setSession] = useState<ClientSession | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const intervalRef = useRef(BASE_INTERVAL_MS);

  const refresh = useCallback(async () => {
    if (!api) {
      return null;
    }
    try {
      const data = await api.getSession();
      setSession(data);
      setError(null);
      intervalRef.current = BASE_INTERVAL_MS;
      return data;
    } catch (err) {
      if (err instanceof ApiClientError && err.status === 401) {
        setError('session_expired');
      } else {
        setError(err instanceof Error ? err.message : 'Failed to load session');
      }
      intervalRef.current = Math.min(intervalRef.current * 1.5, MAX_INTERVAL_MS);
      return null;
    } finally {
      setLoading(false);
    }
  }, [api]);

  useEffect(() => {
    if (!api || !enabled) {
      return;
    }
    void refresh();
    const timer = setInterval(() => {
      void refresh();
    }, intervalRef.current);
    return () => clearInterval(timer);
  }, [api, enabled, refresh]);

  return { session, error, loading, refresh };
}

export function useQuoteCountdown(expiresAt: string | null) {
  const [remainingMs, setRemainingMs] = useState<number | null>(null);

  useEffect(() => {
    if (!expiresAt) {
      setRemainingMs(null);
      return;
    }
    const tick = () => {
      const ms = new Date(expiresAt).getTime() - Date.now();
      setRemainingMs(Math.max(0, ms));
    };
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [expiresAt]);

  const expired = remainingMs !== null && remainingMs <= 0;
  const label =
    remainingMs === null
      ? ''
      : expired
        ? 'Expired'
        : `${Math.floor(remainingMs / 60000)}:${String(Math.floor((remainingMs % 60000) / 1000)).padStart(2, '0')}`;

  return { remainingMs, expired, label };
}
