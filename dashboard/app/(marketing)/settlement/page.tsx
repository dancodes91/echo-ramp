import type { Metadata } from 'next';

import { SettlementPage } from '@/components/landing/SitePages';
import { settlement } from '@/components/landing/content';

export const metadata: Metadata = {
  title: 'Settlement',
  description: settlement.sub,
};

export default function Page() {
  return <SettlementPage />;
}
