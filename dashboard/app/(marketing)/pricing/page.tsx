import type { Metadata } from 'next';

import { PricingPage } from '@/components/landing/SitePages';
import { pricing } from '@/components/landing/content';

export const metadata: Metadata = {
  title: 'Pricing',
  description: pricing.sub,
};

export default function Page() {
  return <PricingPage />;
}
