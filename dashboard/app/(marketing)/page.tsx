import type { Metadata } from 'next';

import { HomeView } from '@/components/landing/HomeView';
import { home } from '@/components/landing/content';

export const metadata: Metadata = {
  title: { absolute: 'Rheza — Run every shipment from one place' },
  description: home.hero.sub,
};

export default function HomePage() {
  return <HomeView />;
}
