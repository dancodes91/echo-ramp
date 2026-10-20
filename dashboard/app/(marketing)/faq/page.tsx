import type { Metadata } from 'next';

import { FaqPage } from '@/components/landing/SitePages';

export const metadata: Metadata = {
  title: 'Questions',
  description: 'Straight answers about custody, corridors, membership, escrow, and pricing.',
};

export default function Page() {
  return <FaqPage />;
}
