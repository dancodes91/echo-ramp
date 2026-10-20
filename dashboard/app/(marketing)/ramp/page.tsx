import type { Metadata } from 'next';

import { RampPage } from '@/components/landing/SitePages';
import { ramp } from '@/components/landing/content';

export const metadata: Metadata = {
  title: 'Ramp',
  description: ramp.sub,
};

export default function Page() {
  return <RampPage />;
}
