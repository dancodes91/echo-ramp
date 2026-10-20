import type { Metadata } from 'next';

import { CapitalView } from '@/components/landing/CapitalView';
import { capital } from '@/components/landing/content';

export const metadata: Metadata = {
  title: 'For capital providers',
  description: capital.sub,
};

export default function Page() {
  return <CapitalView />;
}
