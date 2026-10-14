'use client';

import { useEffect, useRef, type ReactElement } from 'react';
import { animate, stagger, svg } from 'animejs';

import { capabilities } from '../content';
import { allowsMotion } from '../motion/useLandingMotion';
import { onEnterView } from '../motion/onEnterView';
import ui from '../ui.module.css';
import styles from './CapabilityStrip.module.css';

const ICONS: Record<(typeof capabilities)[number]['id'], ReactElement> = {
  usd: (
    <svg className={styles.icon} viewBox="0 0 24 24" aria-hidden="true">
      <path data-stroke d="M12 3v18M16.5 7.5c-.8-1.2-2.3-2-4.5-2-2.8 0-4.5 1.4-4.5 3.2S9.4 12 12 12s4.5 1.2 4.5 3.3-1.8 3.2-4.5 3.2c-2.3 0-4-1-4.8-2.3" />
    </svg>
  ),
  regions: (
    <svg className={styles.icon} viewBox="0 0 24 24" aria-hidden="true">
      <circle data-stroke cx="12" cy="12" r="8" />
      <path data-stroke d="M4 12h16M12 4c2.2 2.4 3.2 5 3.2 8s-1 5.6-3.2 8c-2.2-2.4-3.2-5-3.2-8s1-5.6 3.2-8z" />
    </svg>
  ),
  approvals: (
    <svg className={styles.icon} viewBox="0 0 24 24" aria-hidden="true">
      <path data-stroke d="M8 11V8a4 4 0 0 1 8 0v3" />
      <rect data-stroke x="5" y="11" width="14" height="9" rx="2" />
    </svg>
  ),
  keys: (
    <svg className={styles.icon} viewBox="0 0 24 24" aria-hidden="true">
      <circle data-stroke cx="8" cy="14" r="3.2" />
      <path data-stroke d="M11 14h9l-2 2M17 14v2" />
    </svg>
  ),
};

export function CapabilityStrip() {
  const root = useRef<HTMLElement>(null);

  useEffect(() => {
    const node = root.current;
    if (!node || !allowsMotion()) {
      return;
    }
    return onEnterView(node, () => {
      const strokes = node.querySelectorAll('[data-stroke]');
      const drawable = svg.createDrawable(strokes);
      animate(drawable, {
        draw: ['0 0', '0 1'],
        duration: 900,
        delay: stagger(80),
        ease: 'inOutQuad',
      });
    });
  }, []);

  return (
    <section ref={root} className={styles.strip} aria-label="What the account includes">
      <div className={ui.wrap}>
        <ul className={styles.grid}>
          {capabilities.map((item) => (
            <li key={item.id} className={styles.card}>
              {ICONS[item.id]}
              <p className={styles.title}>{item.title}</p>
              <p className={styles.body}>{item.body}</p>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
