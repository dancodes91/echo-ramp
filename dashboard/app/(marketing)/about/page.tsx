import type { Metadata } from 'next';

import { AboutPage } from '@/components/landing/SitePages';
import { about } from '@/components/landing/content';

export const metadata: Metadata = {
  title: 'About',
  description: about.why.paragraphs[0],
};

export default function Page() {
  return <AboutPage />;
}
