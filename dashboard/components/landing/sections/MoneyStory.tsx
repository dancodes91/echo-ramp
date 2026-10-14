'use client';

import { useRef } from 'react';
import { animate, svg } from 'animejs';

import { chapters, story } from '../content';
import { DESKTOP_MOTION, gsap, useGSAP } from '../motion/useLandingMotion';
import { DeviceMock } from '../visuals/DeviceMock';
import ui from '../ui.module.css';
import styles from './MoneyStory.module.css';

export function MoneyStory() {
  const root = useRef<HTMLElement>(null);

  useGSAP(() => {
    const mm = gsap.matchMedia();
    mm.add(DESKTOP_MOTION, () => {
      const section = root.current;
      if (!section) {
        return;
      }
      const chapterNodes = section.querySelectorAll<HTMLElement>('[data-chapter]');
      const states = section.querySelectorAll<HTMLElement>('[data-device-state]');
      const rail = section.querySelector<HTMLElement>('[data-rail]');
      const check = section.querySelector('[data-check]');
      let drew = false;

      const stage = section.querySelector<HTMLElement>('[data-stage]');
      const checkDraw = check ? svg.createDrawable(check) : null;
      if (checkDraw) {
        animate(checkDraw, { draw: '0 0', duration: 1 });
      }

      const timeline = gsap.timeline({
        scrollTrigger: {
          trigger: stage ?? section,
          start: 'center center',
          end: '+=160%',
          pin: true,
          scrub: 0.6,
          onUpdate: (self) => {
            if (!drew && self.progress > 0.7 && checkDraw) {
              drew = true;
              animate(checkDraw, {
                draw: '0 1',
                duration: 520,
                ease: 'outQuad',
              });
            }
          },
        },
      });

      if (rail) {
        timeline.fromTo(rail, { scaleY: 0.08 }, { scaleY: 1, ease: 'none', duration: 1 }, 0);
      }

      const swap = (index: number, at: number) => {
        timeline.to(chapterNodes[index], { autoAlpha: 0, y: -18, duration: 0.18 }, at);
        timeline.to(states[index], { autoAlpha: 0, duration: 0.18 }, at);
        timeline.fromTo(
          chapterNodes[index + 1],
          { autoAlpha: 0, y: 18 },
          { autoAlpha: 1, y: 0, duration: 0.22 },
          at + 0.08,
        );
        timeline.fromTo(states[index + 1], { autoAlpha: 0 }, { autoAlpha: 1, duration: 0.22 }, at + 0.08);
      };

      swap(0, 0.28);
      swap(1, 0.62);
    });
  }, { scope: root });

  return (
    <section ref={root} id="product" className={ui.section} aria-labelledby="product-title">
      <div className={ui.wrap}>
        <p className={ui.eyebrow}>{story.eyebrow}</p>
        <h2 id="product-title" className={ui.h2}>
          {story.title}
        </h2>
        <p className={ui.lede}>{story.lede}</p>
        <div className={styles.stage} data-stage>
          <div className={styles.rail} aria-hidden="true">
            <span className={styles.railFill} data-rail />
          </div>
          <div className={styles.chapters}>
            {chapters.map((chapter) => (
              <article key={chapter.id} className={styles.chapter} data-chapter={chapter.id}>
                <p className={styles.kicker}>{chapter.kicker}</p>
                <h3>{chapter.title}</h3>
                <p>{chapter.body}</p>
              </article>
            ))}
          </div>
          <div className={styles.visual}>
            <DeviceMock />
          </div>
        </div>
      </div>
    </section>
  );
}
