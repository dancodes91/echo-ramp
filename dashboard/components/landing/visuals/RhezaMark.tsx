'use client';

import { useEffect, useId, useRef } from 'react';
import { animate, stagger, svg } from 'animejs';

import { allowsMotion } from '../motion/useLandingMotion';
import { onEnterView } from '../motion/onEnterView';
import { MARK_RIBBON_INNER, MARK_RIBBON_OUTER, MARK_SPHERE, MARK_VIEW_BOX } from './markPaths';
import styles from './RhezaMark.module.css';

/**
 * The filled mark is the real logo. Ribbons are filled shapes, so the draw-in
 * traces two orbits with Anime.js and then the filled ribbons take over.
 */
export function RhezaMark() {
  const root = useRef<SVGSVGElement>(null);
  const uid = useId().replace(/:/g, '');
  const sphere = `${uid}-sphere`;
  const ribA = `${uid}-rib-a`;
  const ribB = `${uid}-rib-b`;

  useEffect(() => {
    const node = root.current;
    if (!node || !allowsMotion()) {
      return;
    }
    const outer = node.querySelector<SVGGElement>('[data-ribbon="outer"]');
    const inner = node.querySelector<SVGGElement>('[data-ribbon="inner"]');
    const glow = node.querySelector<SVGCircleElement>('[data-glow]');
    const orbits = node.querySelectorAll<SVGGeometryElement>('[data-orbit]');
    if (!outer || !inner || !glow) {
      return;
    }

    let cancel = () => undefined as void;
    cancel = onEnterView(node, () => {
      const drawable = svg.createDrawable(orbits);
      animate(drawable, {
        draw: ['0 0', '0 1'],
        duration: 1400,
        delay: stagger(180),
        ease: 'inOutQuad',
      });
      animate(orbits, {
        opacity: [0, 0.85, 0],
        duration: 1800,
        delay: stagger(180),
        ease: 'inOutQuad',
      });
      animate(glow, {
        opacity: [0.25, 0.7, 0.45],
        scale: [0.92, 1.08, 1],
        duration: 2200,
        ease: 'inOutSine',
        loop: true,
        alternate: true,
      });
      animate(outer, {
        rotate: [-3, 3],
        duration: 8000,
        ease: 'inOutSine',
        loop: true,
        alternate: true,
        delay: 1100,
      });
      animate(inner, {
        rotate: [3, -3],
        duration: 9000,
        ease: 'inOutSine',
        loop: true,
        alternate: true,
        delay: 1100,
      });
    });
    return () => cancel();
  }, []);

  return (
    <svg
      ref={root}
      className={styles.mark}
      viewBox={MARK_VIEW_BOX}
      role="img"
      aria-label="Rheza"
    >
      <defs>
        <radialGradient id={sphere} cx="0.34" cy="0.28" r="0.85">
          <stop offset="0" stopColor="#A9B8EE" />
          <stop offset="0.4" stopColor="#5D57E0" />
          <stop offset="0.85" stopColor="#2A2A7A" />
          <stop offset="1" stopColor="#1E3A8A" />
        </radialGradient>
        <linearGradient id={ribA} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#E4E9FB" />
          <stop offset="0.45" stopColor="#8FA3E8" />
          <stop offset="1" stopColor="#5D57E0" />
        </linearGradient>
        <linearGradient id={ribB} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#8FA3E8" />
          <stop offset="0.6" stopColor="#5D57E0" />
          <stop offset="1" stopColor="#2A2A7A" />
        </linearGradient>
        <filter id={`${uid}-blur`} x="-40%" y="-40%" width="180%" height="180%">
          <feGaussianBlur stdDeviation="6" />
        </filter>
      </defs>
      <circle
        data-glow
        className={styles.glow}
        cx="61.5"
        cy="61.5"
        r="34"
        fill={`url(#${sphere})`}
        filter={`url(#${uid}-blur)`}
        opacity="0.45"
      />
      <ellipse
        data-orbit
        className={styles.orbit}
        cx="61.5"
        cy="61.5"
        rx="33"
        ry="13"
        stroke={`url(#${ribB})`}
        transform="rotate(-28 61.5 61.5)"
      />
      <ellipse
        data-orbit
        className={styles.orbit}
        cx="61.5"
        cy="61.5"
        rx="27"
        ry="11"
        stroke={`url(#${ribA})`}
        transform="rotate(42 61.5 61.5)"
      />
      <path fill={`url(#${sphere})`} d={MARK_SPHERE} />
      <g data-ribbon="outer" className={styles.ribbon}>
        <path fill={`url(#${ribB})`} fillRule="evenodd" d={MARK_RIBBON_OUTER} />
      </g>
      <g data-ribbon="inner" className={styles.ribbon}>
        <path fill={`url(#${ribA})`} fillRule="evenodd" d={MARK_RIBBON_INNER} />
      </g>
    </svg>
  );
}
