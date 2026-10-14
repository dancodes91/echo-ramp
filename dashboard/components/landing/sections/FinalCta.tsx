'use client';

import { useRef } from 'react';

import { cta, finalCta } from '../content';
import { MagneticLink } from '../MagneticLink';
import { MOTION_OK, gsap, useGSAP } from '../motion/useLandingMotion';
import ui from '../ui.module.css';
import styles from './FinalCta.module.css';

export function FinalCta() {
  const root = useRef<HTMLElement>(null);

  useGSAP(() => {
    const mm = gsap.matchMedia();
    mm.add(MOTION_OK, () => {
      const mark = root.current?.querySelector('[data-drift]');
      if (!mark) {
        return;
      }
      gsap.to(mark, {
        x: 36,
        y: -18,
        duration: 8,
        ease: 'sine.inOut',
        yoyo: true,
        repeat: -1,
      });
    });
  }, { scope: root });

  return (
    <section ref={root} className={styles.band} aria-labelledby="final-title">
      <img
        className={styles.mark}
        data-drift
        src="/branding/rheza_mark_white.svg"
        alt=""
        width={460}
        height={460}
      />
      <div className={`${ui.wrap} ${styles.inner}`}>
        <h2 id="final-title" className={ui.h2}>
          {finalCta.title}
        </h2>
        <p className={styles.body}>{finalCta.body}</p>
        <div className={styles.actions}>
          <MagneticLink href={cta.openAccount.href} variant="onGradient">
            {cta.openAccount.label}
          </MagneticLink>
          <MagneticLink href={cta.signIn.href} variant="ghostOnGradient">
            {cta.signIn.label}
          </MagneticLink>
        </div>
      </div>
    </section>
  );
}
