'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { animate, stagger, svg } from 'animejs';

import { availabilityNote, mapSize, regionSection, regions } from '../content';
import { allowsMotion } from '../motion/useLandingMotion';
import { onEnterView } from '../motion/onEnterView';
import { worldDots } from '../visuals/worldDots';
import ui from '../ui.module.css';
import styles from './RegionMap.module.css';

const ARCS = [
  `M ${regions[0].x} ${regions[0].y} Q 150 230 ${regions[1].x} ${regions[1].y}`,
  `M ${regions[0].x} ${regions[0].y} Q 280 70 ${regions[2].x} ${regions[2].y}`,
  `M ${regions[0].x} ${regions[0].y} Q 360 40 ${regions[3].x} ${regions[3].y}`,
];

export function RegionMap() {
  const root = useRef<HTMLElement>(null);
  const [active, setActive] = useState<(typeof regions)[number]['id']>('us');
  const dots = useMemo(() => worldDots(), []);
  const selected = regions.find((region) => region.id === active) ?? regions[0];

  useEffect(() => {
    const node = root.current;
    if (!node || !allowsMotion()) {
      return;
    }
    return onEnterView(node, () => {
      const arcs = node.querySelectorAll<SVGPathElement>('[data-arc]');
      animate(svg.createDrawable(arcs), {
        draw: ['0 0', '0 1'],
        duration: 1100,
        delay: stagger(220),
        ease: 'inOutQuad',
      });
      const pulses = node.querySelectorAll<SVGCircleElement>('[data-pulse]');
      pulses.forEach((pulse, index) => {
        const path = arcs[index];
        if (!path) {
          return;
        }
        pulse.style.offsetPath = `path('${path.getAttribute('d')}')`;
      });
      animate(pulses, {
        offsetDistance: ['0%', '100%'],
        duration: 2600,
        delay: stagger(280),
        loop: true,
        ease: 'inOutSine',
      });
    });
  }, []);

  return (
    <section ref={root} id="regions" className={`${ui.section} ${styles.band}`} aria-labelledby="regions-title">
      <div className={ui.wrap}>
        <p className={`${ui.eyebrow} ${styles.eyebrow}`}>{regionSection.eyebrow}</p>
        <h2 id="regions-title" className={ui.h2}>
          {regionSection.title}
        </h2>
        <p className={`${ui.lede} ${styles.lede}`}>{regionSection.lede}</p>
        <div className={styles.layout}>
          <div className={styles.mapWrap}>
            <svg
              className={styles.map}
              viewBox={`0 0 ${mapSize.width} ${mapSize.height}`}
              role="img"
              aria-label="Stylised map of Rheza payment regions"
            >
              {dots.map(([x, y]) => (
                <circle key={`${x}-${y}`} className={styles.dot} cx={x} cy={y} r="2.1" />
              ))}
              {ARCS.map((d, index) => (
                <path key={d} className={styles.arc} d={d} data-arc />
              ))}
              {ARCS.map((d) => (
                <circle key={`pulse-${d}`} className={styles.pulse} r="3.5" data-pulse cx="0" cy="0" />
              ))}
            </svg>
            {regions.map((region) => (
              <button
                key={region.id}
                type="button"
                className={region.id === active ? `${styles.node} ${styles.nodeActive}` : styles.node}
                style={{ left: `${(region.x / mapSize.width) * 100}%`, top: `${(region.y / mapSize.height) * 100}%` }}
                aria-pressed={region.id === active}
                aria-label={region.name}
                onMouseEnter={() => setActive(region.id)}
                onFocus={() => setActive(region.id)}
                onClick={() => setActive(region.id)}
              >
                <span />
              </button>
            ))}
          </div>
          <article className={styles.card} aria-live="polite">
            <h3>{selected.name}</h3>
            <p className={styles.method}>{selected.method}</p>
            <p className={styles.detail}>{selected.detail}</p>
            <p className={styles.note}>{availabilityNote}</p>
          </article>
        </div>
      </div>
    </section>
  );
}
