'use client';

import { useRef } from 'react';

import { cta, home } from './content';
import { MagneticLink } from './MagneticLink';
import { MOTION_OK, SplitText, gsap, useGSAP } from './motion/useLandingMotion';
import { CorridorList } from './sections/CorridorList';
import { RhezaMark } from './visuals/RhezaMark';
import homeStyles from './sections/Hero.module.css';
import pages from './pages.module.css';
import ui from './ui.module.css';

export function HomeView() {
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
    <>
      <div className={ui.wrap}>
        <section ref={root} className={homeStyles.hero} aria-labelledby="hero-title">
          <div className={homeStyles.copy}>
            <p className={ui.eyebrow} data-reveal>
              {home.hero.kicker}
            </p>
            <h1 id="hero-title" ref={headline} className={homeStyles.headline}>
              {home.hero.title}
            </h1>
            <p className={homeStyles.subline} data-reveal>
              {home.hero.sub}
            </p>
            <div className={homeStyles.actions} data-reveal>
              <MagneticLink href={cta.invitation.href}>{cta.invitation.label}</MagneticLink>
              <MagneticLink href={cta.how.href} variant="line">
                {cta.how.label}
              </MagneticLink>
            </div>
          </div>
          <div className={homeStyles.stage} aria-hidden="true">
            <div className={homeStyles.wash} />
            <div className={homeStyles.mark}>
              <RhezaMark />
            </div>
          </div>
        </section>
      </div>

      <section className={ui.section} aria-label="Three facts">
        <div className={ui.wrap}>
          <div className={`${pages.grid} ${pages.facts}`}>
            {home.facts.map((fact) => (
              <article key={fact.title} className={pages.card}>
                <h2>{fact.title}</h2>
                <p>{fact.body}</p>
              </article>
            ))}
          </div>
        </div>
      </section>

      <section className={ui.section}>
        <div className={ui.wrap}>
          <p className={ui.eyebrow}>{home.problem.kicker}</p>
          <h2 className={ui.h2}>{home.problem.title}</h2>
          <p className={ui.lede}>{home.problem.body}</p>
        </div>
      </section>

      <section className={ui.section} aria-labelledby="products-title">
        <div className={ui.wrap}>
          <p className={ui.eyebrow}>{home.products.kicker}</p>
          <h2 id="products-title" className={ui.h2}>
            {home.products.title}
          </h2>
          <div className={pages.grid}>
            {home.products.items.map((item) => (
              <article key={item.href} className={pages.card}>
                <h3>{item.title}</h3>
                <p>{item.body}</p>
                <p>
                  <a href={item.href}>Learn more</a>
                </p>
              </article>
            ))}
          </div>
        </div>
      </section>

      <section className={ui.section} aria-labelledby="trade-title">
        <div className={ui.wrap}>
          <p className={ui.eyebrow}>{home.trade.kicker}</p>
          <h2 id="trade-title" className={ui.h2}>
            {home.trade.title}
          </h2>
          <ol className={pages.steps}>
            {home.trade.steps.map((step) => (
              <li key={step.n} className={pages.step}>
                <span className={pages.num}>{step.n}</span>
                <div>
                  <h3>{step.title}</h3>
                  <p>{step.body}</p>
                </div>
              </li>
            ))}
          </ol>
        </div>
      </section>

      <section className={ui.section} aria-labelledby="control-title">
        <div className={ui.wrap}>
          <p className={ui.eyebrow}>{home.control.kicker}</p>
          <h2 id="control-title" className={ui.h2}>
            {home.control.title}
          </h2>
          <p className={ui.lede}>{home.control.body}</p>
          <div className={pages.actions}>
            <MagneticLink href={cta.control.href} variant="line">
              {cta.control.label}
            </MagneticLink>
          </div>
        </div>
      </section>

      <section className={ui.section} aria-labelledby="corridors-title">
        <div className={ui.wrap}>
          <p className={ui.eyebrow}>{home.corridors.kicker}</p>
          <h2 id="corridors-title" className={ui.h2}>
            {home.corridors.title}
          </h2>
          <p className={ui.lede}>{home.corridors.body}</p>
          <CorridorList />
        </div>
      </section>

      <section className={ui.section} aria-labelledby="membership-title">
        <div className={ui.wrap}>
          <p className={ui.eyebrow}>{home.membership.kicker}</p>
          <h2 id="membership-title" className={ui.h2}>
            {home.membership.title}
          </h2>
          <p className={ui.lede}>{home.membership.body}</p>
          <div className={pages.actions}>
            <MagneticLink href={cta.invitation.href}>{cta.invitation.label}</MagneticLink>
            <MagneticLink href={cta.signIn.href} variant="line">
              {cta.memberSignIn.label}
            </MagneticLink>
          </div>
        </div>
      </section>

      <section className={ui.section} aria-label="Close">
        <div className={ui.wrap}>
          <h2 className={ui.h2}>{home.close}</h2>
        </div>
      </section>
    </>
  );
}
