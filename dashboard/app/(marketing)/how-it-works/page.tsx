import type { Metadata } from 'next';

import { HowPage } from '@/components/landing/SitePages';
import { howItWorks } from '@/components/landing/content';

export const metadata: Metadata = {
  title: 'How it works',
  description: howItWorks.sub,
};

export default function Page() {
  return <HowPage />;
}
