import { describe, expect, it } from 'vitest';

import {
  HUB_OFFERINGS,
  hubOfferingsForCapability,
  quoteFiatForOffering,
  railActivityLabel,
} from '../../src/domain/hub-catalog.js';
import { ProviderCapability } from '../../src/types/index.js';

describe('hub catalog', () => {
  it('lists rails in a stable display order with no preference ranking', () => {
    const incoming = hubOfferingsForCapability(ProviderCapability.FiatIn).map((row) => row.provider);
    expect(incoming).toEqual(['privy', 'honeycoin', 'avenia', 'onmeta', 'lydiam', 'bcb']);
    expect(HUB_OFFERINGS.some((row) => row.availability === 'coming_soon')).toBe(true);
  });

  it('quotes each rail in its own corridor currency', () => {
    const honey = { provider: 'honeycoin', defaultFiat: 'KES' };
    const avenia = { provider: 'avenia', defaultFiat: 'BRL' };
    const onmeta = { provider: 'onmeta', defaultFiat: 'INR' };
    const supports = (currency: string) => currency === 'KES' || currency === 'NGN';
    expect(quoteFiatForOffering(honey, 'BRL', supports)).toBe('KES');
    expect(quoteFiatForOffering(honey, 'NGN', supports)).toBe('NGN');
    expect(quoteFiatForOffering(avenia, 'BRL', supports)).toBe('BRL');
    expect(quoteFiatForOffering(onmeta, 'BRL', supports)).toBe('INR');
  });

  it('points live money rails at dedicated Add money / Cash out screens', () => {
    const fiatIn = hubOfferingsForCapability(ProviderCapability.FiatIn);
    expect(fiatIn.find((row) => row.provider === 'privy')?.href).toContain('/platform/add-money');
    expect(fiatIn.find((row) => row.provider === 'honeycoin')?.href).toContain('rail=honeycoin');
    const fiatOut = hubOfferingsForCapability(ProviderCapability.FiatOut);
    expect(fiatOut.find((row) => row.provider === 'avenia')?.href).toContain('/platform/cash-out');
    expect(
      HUB_OFFERINGS.find(
        (row) => row.provider === 'privy' && row.capability === ProviderCapability.Kyc,
      )?.href,
    ).toBe('/platform/verification');
  });

  it('labels activity by provider region instead of hardcoding Africa', () => {
    expect(railActivityLabel('avenia', 'BR', 'BRL')).toContain('Avenia');
    expect(railActivityLabel('avenia', 'BR', 'BRL')).toContain('BRL');
    expect(railActivityLabel('onmeta', 'IN', 'INR')).toContain('India');
    expect(railActivityLabel('honeycoin', 'KE', 'KES')).toContain('Africa');
  });
});
