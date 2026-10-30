import localFont from 'next/font/local';
import type { Metadata } from 'next';
import type { ReactNode } from 'react';

import './reset.css';

// Google Fonts sometimes returns an extensionless file URL. next/font then crashes the production build.
const inter = localFont({
  src: '../node_modules/@fontsource-variable/inter/files/inter-latin-wght-normal.woff2',
  weight: '100 900',
  display: 'swap',
});

export const metadata: Metadata = {
  title: 'Rheza',
  description: 'Rheza native platform, Ramp Console, and integrator ops',
  icons: { icon: '/branding/rheza_app_icon.svg' },
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={inter.className}>
      <body>{children}</body>
    </html>
  );
}
