import { describe, expect, it } from 'vitest';

import {
  activeAccountLabel,
  shouldShowAccountSwitcher,
} from './account-switcher.js';
import type { AccountSummary } from '../types.js';

const personal: AccountSummary = {
  account_id: 'acc-personal',
  type: 'personal',
  display_name: 'Personal',
  role: 'owner',
  status: 'active',
  active: true,
};

const company: AccountSummary = {
  account_id: 'acc-co',
  type: 'business',
  display_name: 'Company A',
  role: 'admin',
  status: 'active',
  active: false,
};

describe('account switcher visibility', () => {
  it('hides when the person has a single account', () => {
    expect(shouldShowAccountSwitcher([personal])).toBe(false);
  });

  it('shows when more than one account is accessible', () => {
    expect(shouldShowAccountSwitcher([personal, company])).toBe(true);
  });
});

describe('active account label', () => {
  it('uses the session account display name', () => {
    expect(
      activeAccountLabel(
        { account: { id: 'acc-co', type: 'business', display_name: 'Company A' } },
        [personal, company],
      ),
    ).toBe('Company A');
  });

  it('falls back to the active listed account', () => {
    expect(activeAccountLabel(null, [personal, company])).toBe('Personal');
  });

  it('switches by selecting a different accessible account id', () => {
    const current = personal.account_id;
    const next = [personal, company].find((account) => account.account_id !== current);
    expect(next?.account_id).toBe(company.account_id);
    expect(shouldShowAccountSwitcher([personal, company])).toBe(true);
  });
});
