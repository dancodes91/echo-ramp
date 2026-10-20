import type { Metadata } from 'next';

import { FinancePage } from '@/components/landing/SitePages';
import { finance } from '@/components/landing/content';

export const metadata: Metadata = {
  title: 'Trade finance',
  description: finance.sub,
};

export default function Page() {
  return <FinancePage />;
}
