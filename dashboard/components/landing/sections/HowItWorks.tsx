'use client';

import { useRef } from 'react';

import { cta, steps, stepsSection } from '../content';
import { MagneticLink } from '../MagneticLink';
import { DESKTOP_MOTION, gsap, useGSAP } from '../motion/useLandingMotion';
import ui from '../ui.module.css';
import styles from './HowItWorks.module.css';

export function HowItWorks() {
  const root = useRef<HTMLElement>(null);

  useGSAP(() => {
    const mm = gsap.matchMedia();
    mm.add(DESKTOP_MOTION, () => {
      const section = root.current;
      if (!section) {
        return;
      }
      const list = section.querySelector('[data-steps]');
      gsap.from(section.querySelector('[data-line]'), {
        scaleY: 0,
        ease: 'none',
        scrollTrigger: { trigger: list, start: 'top 75%', end: 'bottom 65%', scrub: true },
      });
      gsap.from(section.querySelectorAll('[data-step]'), {
        opacity: 0,
        y: 16,
        stagger: 0.12,
        duration: 0.5,
        ease: 'power2.out',
        scrollTrigger: { trigger: list, start: 'top 80%', once: true },
      });
    });
  }, { scope: root });

  return (
    <section ref={root} className={ui.section} aria-labelledby="steps-title">
      <div className={ui.wrap}>
        <p className={ui.eyebrow}>{stepsSection.eyebrow}</p>
        <h2 id="steps-title" className={ui.h2}>
          {stepsSection.title}
        </h2>
        <div className={styles.list} data-steps>
          <span className={styles.line} data-line aria-hidden="true" />
          <ol>
          {steps.map((step, index) => (
            <li key={step.n} className={styles.step} data-step>
              <span className={styles.num}>{step.n}</span>
              <div>
                <h3>{step.title}</h3>
                <p>{step.body}</p>
                {index === steps.length - 1 ? (
                  <div className={styles.cta}>
                    <MagneticLink href={cta.openAccount.href}>{cta.openAccount.label}</MagneticLink>
                  </div>
                ) : null}
              </div>
            </li>
          ))}
          </ol>
        </div>
      </div>
    </section>
  );
}
