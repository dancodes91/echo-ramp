import type { Metadata, Viewport } from 'next';
import { Inter_Tight } from 'next/font/google';

import { LandingPage } from '@/components/landing/LandingPage';

const display = Inter_Tight({
  subsets: ['latin'],
  weight: ['600', '700'],
  variable: '--font-display',
  display: 'swap',
});

export const viewport: Viewport = {
  themeColor: '#100F26',
};

export const metadata: Metadata = {
  title: 'Rheza — One account for business payments',
  description:
    'Add money, pay, and cash out from one USD balance. Owners and admins approve every payment. Rheza never holds the money.',
  openGraph: {
    title: 'Rheza',
    description:
      'Add money, pay, and cash out from one USD balance. Owners and admins approve every payment.',
    images: [{ url: '/branding/rheza_lockup_colour_dark.svg', alt: 'Rheza' }],
  },
};

export default function HomePage() {
  return (
    <div className={display.variable}>
      <LandingPage />
    </div>
  );
}
