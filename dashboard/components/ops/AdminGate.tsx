'use client';

import { FormEvent, type ReactNode, useState } from 'react';

import { Card } from '@/components/ui/Card';
import {
  AdminApiError,
  adminFetch,
  clearAdminKey,
  readAdminKey,
  writeAdminKey,
} from '@/lib/adminApi';

export function AdminGate({ children }: { children: ReactNode }) {
  const [key, setKey] = useState(readAdminKey);
  const [draft, setDraft] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);

  if (!key) {
    return (
      <Card
        title="Operator sign-in"
        hint="Paste the server ADMIN_API_KEY. It stays in this tab's sessionStorage and is never sent as a Next public env var. This is API-key auth, not MFA."
      >
        <form
          className="field"
          onSubmit={async (event: FormEvent) => {
            event.preventDefault();
            setChecking(true);
            setError(null);
            writeAdminKey(draft.trim());
            try {
              await adminFetch('/v1/admin/overview');
              setKey(draft.trim());
            } catch (err) {
              clearAdminKey();
              setError(
                err instanceof AdminApiError
                  ? err.message
                  : 'Could not reach the admin API. Confirm the Rheza API is running and ADMIN_API_KEY is set.',
              );
            } finally {
              setChecking(false);
            }
          }}
        >
          <label htmlFor="admin-key">Admin API key</label>
          <input
            id="admin-key"
            type="password"
            autoComplete="off"
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            placeholder="ADMIN_API_KEY"
          />
          {error ? <p className="card__hint">{error}</p> : null}
          <button className="btn btn--primary" type="submit" disabled={checking || draft.trim().length < 32}>
            {checking ? 'Checking…' : 'Continue'}
          </button>
        </form>
      </Card>
    );
  }

  return <>{children}</>;
}
