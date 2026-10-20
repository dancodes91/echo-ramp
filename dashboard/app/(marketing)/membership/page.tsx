import type { Metadata } from 'next';

import { MembershipPage } from '@/components/landing/SitePages';
import { membership } from '@/components/landing/content';

export const metadata: Metadata = {
  title: 'Membership',
  description: membership.sub,
};

export default function Page() {
  return <MembershipPage />;
}
