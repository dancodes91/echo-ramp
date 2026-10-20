import type { Metadata } from 'next';

import { EscrowPage } from '@/components/landing/SitePages';
import { escrow } from '@/components/landing/content';

export const metadata: Metadata = {
  title: 'Escrow',
  description: escrow.sub,
};

export default function Page() {
  return <EscrowPage />;
}
