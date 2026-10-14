'use client';

import { useLayoutEffect } from 'react';

import { brandCssVars } from '@/theme/brand';

import { allowsMotion } from './motion/useLandingMotion';
import { CapabilityStrip } from './sections/CapabilityStrip';
import { ControlSecurity } from './sections/ControlSecurity';
import { Faq } from './sections/Faq';
import { FinalCta } from './sections/FinalCta';
import { Footer } from './sections/Footer';
import { Hero } from './sections/Hero';
import { HowItWorks } from './sections/HowItWorks';
import { MoneyStory } from './sections/MoneyStory';
import { Nav } from './sections/Nav';
import { RegionMap } from './sections/RegionMap';
import styles from './landing.module.css';
import ui from './ui.module.css';

export function LandingPage() {
  useLayoutEffect(() => {
    if (!allowsMotion()) {
      return;
    }
    document.documentElement.dataset.rhezaMotion = 'on';
    return () => {
      delete document.documentElement.dataset.rhezaMotion;
    };
  }, []);

  return (
    <div id="top" className={styles.page} style={brandCssVars()}>
      <a className={styles.skip} href="#hero-title">
        Skip to content
      </a>
      <Nav />
      <main>
        <div className={ui.wrap}>
          <Hero />
        </div>
        <CapabilityStrip />
        <MoneyStory />
        <RegionMap />
        <ControlSecurity />
        <HowItWorks />
        <Faq />
        <FinalCta />
      </main>
      <Footer />
    </div>
  );
}
