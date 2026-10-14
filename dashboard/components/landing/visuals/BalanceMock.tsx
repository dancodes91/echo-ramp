'use client';

import { useEffect, useRef } from 'react';
import { animate, stagger } from 'animejs';

import { hero } from '../content';
import { allowsMotion, gsap } from '../motion/useLandingMotion';
import { onEnterView } from '../motion/onEnterView';
import styles from './BalanceMock.module.css';

export function BalanceMock() {
  const card = useRef<HTMLElement>(null);
  const whole = useRef<HTMLSpanElement>(null);
  const xTo = useRef<gsap.QuickToFunc | null>(null);
  const yTo = useRef<gsap.QuickToFunc | null>(null);

  useEffect(() => {
    const node = card.current;
    const figure = whole.current;
    if (!node || !figure || !allowsMotion()) {
      return;
    }
    return onEnterView(node, () => {
      const sample = { value: 0 };
      animate(sample, {
        value: hero.sampleTarget,
        duration: 1400,
        ease: 'outExpo',
        onUpdate: () => {
          figure.textContent = groupInteger(sample.value);
        },
      });
      const rows = node.querySelectorAll('[data-row]');
      animate(rows, {
        opacity: [0, 1],
        translateY: [10, 0],
        delay: stagger(90, { start: 280 }),
        duration: 480,
        ease: 'outQuad',
      });
    });
  }, []);

  const onMove = (event: React.PointerEvent<HTMLElement>) => {
    const node = card.current;
    if (!node || !allowsMotion() || window.matchMedia('(pointer: coarse)').matches) {
      return;
    }
    if (!xTo.current || !yTo.current) {
      xTo.current = gsap.quickTo(node, 'rotationY', { duration: 0.45, ease: 'power3' });
      yTo.current = gsap.quickTo(node, 'rotationX', { duration: 0.45, ease: 'power3' });
    }
    const rect = node.getBoundingClientRect();
    const dx = (event.clientX - (rect.left + rect.width / 2)) / rect.width;
    const dy = (event.clientY - (rect.top + rect.height / 2)) / rect.height;
    xTo.current(dx * 8);
    yTo.current(dy * -6);
  };

  const onLeave = () => {
    xTo.current?.(0);
    yTo.current?.(0);
  };

  return (
    <article
      ref={card}
      className={styles.card}
      aria-label={hero.previewLabel}
      onPointerMove={onMove}
      onPointerLeave={onLeave}
    >
      <p className={styles.kicker}>{hero.previewLabel}</p>
      <p className={styles.label}>{hero.availableLabel}</p>
      <p className={styles.amount}>
        <span ref={whole} className={styles.whole}>
          1,240,000
        </span>
        <span className={styles.fraction}>{hero.sampleFraction}</span>
        <span className={styles.currency}>{hero.sampleCurrency}</span>
      </p>
      <ul className={styles.list}>
        {hero.activity.map((item) => (
          <li key={item.title} className={styles.row} data-row>
            <div>
              <p className={styles.title}>{item.title}</p>
              <p className={styles.detail}>{item.detail}</p>
            </div>
            <span className={item.tone === 'in' ? `${styles.tone} ${styles.in}` : styles.tone}>
              {item.tone === 'in' ? 'In' : 'Out'}
            </span>
          </li>
        ))}
      </ul>
    </article>
  );
}

function groupInteger(value: number) {
  const digits = Math.max(0, Math.round(value)).toString();
  return digits.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}
