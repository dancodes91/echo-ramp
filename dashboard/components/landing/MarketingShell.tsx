'use client';

import { usePathname } from 'next/navigation';
import { useLayoutEffect, useRef, type ReactNode } from 'react';

import { brandCssVars } from '@/theme/brand';

import { allowsMotion, gsap, useGSAP } from './motion/useLandingMotion';
import { Footer } from './sections/Footer';
import { Nav } from './sections/Nav';
import styles from './landing.module.css';

export function MarketingShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const main = useRef<HTMLElement>(null);

  useLayoutEffect(() => {
    if (!allowsMotion()) {
      return;
    }
    document.documentElement.dataset.rhezaMotion = 'on';
    return () => {
      delete document.documentElement.dataset.rhezaMotion;
    };
  }, []);

  useGSAP(
    () => {
      if (pathname === '/' || !allowsMotion() || !main.current) {
        return;
      }
      gsap.from(main.current.children, {
        y: 16,
        autoAlpha: 0,
        duration: 0.5,
        stagger: 0.06,
        ease: 'power2.out',
        clearProps: 'transform,opacity,visibility',
      });
    },
    { dependencies: [pathname], scope: main },
  );

  return (
    <div id="top" className={styles.page} style={brandCssVars()}>
      <a className={styles.skip} href="#content">
        Skip to content
      </a>
      <Nav />
      <main id="content" ref={main}>
        {children}
      </main>
      <Footer />
    </div>
  );
}
