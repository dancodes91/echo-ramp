'use client';

import { useRef } from 'react';

import { cta, hero } from '../content';
import { MagneticLink } from '../MagneticLink';
import { MOTION_OK, SplitText, gsap, useGSAP } from '../motion/useLandingMotion';
import { BalanceMock } from '../visuals/BalanceMock';
import { RhezaMark } from '../visuals/RhezaMark';
import ui from '../ui.module.css';
import styles from './Hero.module.css';

export function Hero() {
  const root = useRef<HTMLElement>(null);
  const headline = useRef<HTMLHeadingElement>(null);

  useGSAP(() => {
    const mm = gsap.matchMedia();
    mm.add(MOTION_OK, () => {
      const heading = headline.current;
      if (!heading) {
        return;
      }
      const split = new SplitText(heading, { type: 'lines', mask: 'lines' });
      const intro = gsap.timeline();
      intro.from(split.lines, {
        yPercent: 110,
        duration: 0.9,
        stagger: 0.08,
        ease: 'power3.out',
      });
      intro.from(
        root.current?.querySelectorAll('[data-reveal]') ?? [],
        { y: 16, opacity: 0, duration: 0.65, stagger: 0.08, ease: 'power2.out' },
        0.25,
      );
      return () => split.revert();
    });
  }, { scope: root });

  return (
    <section ref={root} className={styles.hero} aria-labelledby="hero-title">
      <div className={styles.copy}>
        <p className={ui.eyebrow} data-reveal>
          {hero.eyebrow}
        </p>
        <h1 id="hero-title" ref={headline} className={styles.headline}>
          {hero.headline}
        </h1>
        <p className={styles.subline} data-reveal>
          {hero.subline}
        </p>
        <div className={styles.actions} data-reveal>
          <MagneticLink href={cta.openAccount.href}>{cta.openAccount.label}</MagneticLink>
          <MagneticLink href={cta.signIn.href} variant="line">
            {cta.signIn.label}
          </MagneticLink>
        </div>
      </div>
      <div className={styles.stage}>
        <div className={styles.wash} aria-hidden="true" />
        <div className={styles.mark}>
          <RhezaMark />
        </div>
        <div className={styles.card}>
          <BalanceMock />
        </div>
      </div>
    </section>
  );
}
