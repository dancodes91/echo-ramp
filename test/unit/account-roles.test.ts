import { describe, expect, it } from 'vitest';

import { AccountService } from '../../src/services/account.service.js';
import { AccountAccessRole } from '../../src/types/index.js';

describe('AccountService role ranks', () => {
  const service = new AccountService();

  it('lets owner and admin move money, but not viewer', () => {
    expect(service.canMoveMoney(AccountAccessRole.Owner)).toBe(true);
    expect(service.canMoveMoney(AccountAccessRole.Admin)).toBe(true);
    expect(service.canMoveMoney(AccountAccessRole.Viewer)).toBe(false);
  });

  it('treats owner as satisfying admin and viewer minimums', () => {
    expect(service.roleMeets(AccountAccessRole.Owner, AccountAccessRole.Admin)).toBe(true);
    expect(service.roleMeets(AccountAccessRole.Admin, AccountAccessRole.Viewer)).toBe(true);
    expect(service.roleMeets(AccountAccessRole.Viewer, AccountAccessRole.Admin)).toBe(false);
  });
});
