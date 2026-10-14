'use client';

import { useEffect, useRef, useState } from 'react';
import { animate } from 'animejs';

import { faq, faqSection } from '../content';
import { allowsMotion } from '../motion/useLandingMotion';
import ui from '../ui.module.css';
import styles from './Faq.module.css';

export function Faq() {
  const [openId, setOpenId] = useState<string | null>(faq[0].id);
  const panels = useRef<Record<string, HTMLDivElement | null>>({});

  useEffect(() => {
    const first = panels.current[faq[0].id];
    if (first) {
      first.style.height = 'auto';
    }
  }, []);

  const toggle = (id: string) => {
    const current = openId;
    const next = current === id ? null : id;
    const reduce = !allowsMotion();

    if (current && panels.current[current]) {
      const panel = panels.current[current];
      if (panel) {
        if (reduce) {
          panel.style.height = '0px';
        } else {
          panel.style.height = `${panel.offsetHeight}px`;
          animate(panel, { height: 0, duration: 260, ease: 'outQuad' });
        }
      }
    }

    if (next && panels.current[next]) {
      const panel = panels.current[next];
      const inner = panel?.firstElementChild;
      if (panel && inner instanceof HTMLElement) {
        const target = inner.offsetHeight;
        if (reduce) {
          panel.style.height = `${target}px`;
        } else {
          animate(panel, {
            height: [panel.offsetHeight, target],
            duration: 320,
            ease: 'outQuad',
            onComplete: () => {
              panel.style.height = 'auto';
            },
          });
        }
      }
    }

    setOpenId(next);
  };

  return (
    <section id="faq" className={ui.section} aria-labelledby="faq-title">
      <div className={ui.wrap}>
        <p className={ui.eyebrow}>{faqSection.eyebrow}</p>
        <h2 id="faq-title" className={ui.h2}>
          {faqSection.title}
        </h2>
        <div className={styles.list}>
          {faq.map((item) => {
            const open = openId === item.id;
            const panelId = `faq-${item.id}`;
            return (
              <div key={item.id} className={styles.item}>
                <h3>
                  <button
                    type="button"
                    className={styles.button}
                    aria-expanded={open}
                    aria-controls={panelId}
                    onClick={() => toggle(item.id)}
                  >
                    {item.q}
                    <span className={styles.icon} aria-hidden="true">
                      {open ? '–' : '+'}
                    </span>
                  </button>
                </h3>
                <div
                  id={panelId}
                  className={styles.panel}
                  ref={(node) => {
                    panels.current[item.id] = node;
                  }}
                >
                  <p>{item.a}</p>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
