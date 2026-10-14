'use client';

import { useEffect, useRef, useState } from 'react';
import { animate, stagger } from 'animejs';

import { cta, navLinks } from '../content';
import { MagneticLink } from '../MagneticLink';
import { allowsMotion, ScrollTrigger, useGSAP } from '../motion/useLandingMotion';
import styles from './Nav.module.css';

export function Nav() {
  const bar = useRef<HTMLElement>(null);
  const sheet = useRef<HTMLDivElement>(null);
  const menuButton = useRef<HTMLButtonElement>(null);
  const restoreFocus = useRef(false);
  const [open, setOpen] = useState(false);

  useGSAP(() => {
    ScrollTrigger.create({
      start: 16,
      end: 99999,
      toggleClass: { targets: bar.current, className: styles.scrolled },
    });
  }, { scope: bar });

  useEffect(() => {
    if (!open) {
      return;
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        restoreFocus.current = true;
        setOpen(false);
        return;
      }
      if (event.key !== 'Tab' || !sheet.current) {
        return;
      }
      const focusable = Array.from(sheet.current.querySelectorAll<HTMLElement>('a, button'));
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (!first || !last) {
        return;
      }
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('keydown', onKey);
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    sheet.current?.querySelector('button')?.focus();
    if (allowsMotion() && sheet.current) {
      animate(sheet.current.querySelectorAll('[data-sheet-link]'), {
        opacity: [0, 1],
        translateY: [14, 0],
        delay: stagger(55),
        duration: 420,
        ease: 'outQuad',
      });
    }
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = previous;
      if (restoreFocus.current) {
        restoreFocus.current = false;
        menuButton.current?.focus();
      }
    };
  }, [open]);

  const close = (restore = false) => {
    restoreFocus.current = restore;
    setOpen(false);
  };

  return (
    <>
      <header ref={bar} className={styles.bar}>
        <a className={styles.logo} href="#top" aria-label="Rheza, home">
          <img src="/branding/rheza_lockup_colour_dark.svg" alt="" width={132} height={28} />
        </a>
        <nav className={styles.links} aria-label="Page">
          {navLinks.map((link) => (
            <a key={link.href} href={link.href}>
              {link.label}
            </a>
          ))}
        </nav>
        <div className={styles.actions}>
          <MagneticLink href={cta.signIn.href} variant="ghost">
            {cta.signIn.label}
          </MagneticLink>
          <MagneticLink href={cta.openAccount.href} variant="primary">
            {cta.openAccount.label}
          </MagneticLink>
        </div>
        <button
          ref={menuButton}
          type="button"
          className={styles.menuButton}
          aria-expanded={open}
          aria-controls="landing-menu"
          onClick={() => setOpen(true)}
        >
          Menu
        </button>
      </header>
      {open ? (
        <div ref={sheet} id="landing-menu" className={styles.sheet} role="dialog" aria-modal="true" aria-label="Menu">
          <button type="button" className={styles.close} onClick={() => close(true)}>
            Close
          </button>
          <nav aria-label="Page">
            {navLinks.map((link) => (
              <a key={link.href} href={link.href} data-sheet-link onClick={() => close()}>
                {link.label}
              </a>
            ))}
          </nav>
          <div className={styles.sheetActions}>
            <MagneticLink href={cta.signIn.href} variant="line" onClick={() => close()}>
              {cta.signIn.label}
            </MagneticLink>
            <MagneticLink href={cta.openAccount.href} variant="primary" onClick={() => close()}>
              {cta.openAccount.label}
            </MagneticLink>
          </div>
        </div>
      ) : null}
    </>
  );
}
