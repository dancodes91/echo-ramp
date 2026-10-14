'use client';

import { useRef } from 'react';

import { security } from '../content';
import { MOTION_OK, gsap, useGSAP } from '../motion/useLandingMotion';
import { ApprovalCard } from '../visuals/ApprovalCard';
import ui from '../ui.module.css';
import styles from './ControlSecurity.module.css';

export function ControlSecurity() {
  const root = useRef<HTMLElement>(null);

  useGSAP(() => {
    const mm = gsap.matchMedia();
    mm.add(MOTION_OK, () => {
      const section = root.current;
      if (!section) {
        return;
      }
      const timeline = gsap.timeline({
        scrollTrigger: { trigger: section, start: 'top 68%', once: true },
      });
      timeline.from(section.querySelectorAll('[data-approver]'), {
        opacity: 0,
        scale: 0.94,
        stagger: 0.16,
        duration: 0.45,
        ease: 'power2.out',
      });
      timeline.from(
        section.querySelector('[data-badge]'),
        { opacity: 0, scale: 0.6, rotate: -8, duration: 0.45, ease: 'back.out(1.8)' },
        '-=0.05',
      );
    });
  }, { scope: root });

  return (
    <section ref={root} id="security" className={ui.section} aria-labelledby="security-title">
      <div className={ui.wrap}>
        <p className={ui.eyebrow}>{security.eyebrow}</p>
        <h2 id="security-title" className={ui.h2}>
          {security.title}
        </h2>
        <div className={styles.layout}>
          <ul className={styles.points}>
            {security.points.map((point) => (
              <li key={point.title}>
                <h3>{point.title}</h3>
                <p>{point.body}</p>
              </li>
            ))}
          </ul>
          <div className={styles.visual}>
            <ApprovalCard />
          </div>
        </div>
      </div>
    </section>
  );
}
