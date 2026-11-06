import { describe, expect, it } from 'vitest';

import { redactInvitationUrl } from '../../src/lib/invitation-log.js';
import { verifiedEmailsFromPrivyUser } from '../../src/services/invitation-recipient.js';

describe('invitation privacy', () => {
  it('redacts invitation tokens in paths and query strings', () => {
    const token = 'abcDEF123_-tokenValue';
    expect(redactInvitationUrl(`/v1/client/workspaces/invitations/${token}/accept`)).toBe(
      '/v1/client/workspaces/invitations/[redacted]/accept',
    );
    expect(redactInvitationUrl(`/platform/invitations?token=${token}`)).toBe('/platform/invitations?token=[redacted]');
    expect(redactInvitationUrl(`/v1/client/workspaces/${token}`)).toContain(token);
  });

  it('keeps only emails Privy has verified', () => {
    expect(verifiedEmailsFromPrivyUser({
      linked_accounts: [
        { type: 'email', address: 'A@Example.com', verified_at: 10 },
        { type: 'email', address: 'plain@example.com' },
        { type: 'google_oauth', email: 'G@Example.com', verified_at: 11 },
        { type: 'wallet', address: '0xabc', verified_at: 12 },
      ],
    })).toEqual(['a@example.com', 'g@example.com']);
    expect(verifiedEmailsFromPrivyUser({ linked_accounts: [] })).toEqual([]);
    expect(verifiedEmailsFromPrivyUser(null)).toEqual([]);
  });
});
