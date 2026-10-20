import Link from 'next/link';

import { footerColumns, legalNotice, tagline } from '../content';
import ui from '../ui.module.css';
import styles from './Footer.module.css';

export function Footer() {
  const year = new Date().getFullYear();

  return (
    <footer className={styles.footer}>
      <div className={ui.wrap}>
        <div className={styles.grid}>
          <Link href="/" aria-label="Rheza, home">
            <img className={styles.logo} src="/branding/rheza_lockup_colour_dark.svg" alt="" width={128} height={28} />
          </Link>
          {footerColumns.map((column) => (
            <div key={column.title} className={styles.column}>
              <p>{column.title}</p>
              <ul>
                {column.links.map((link) => (
                  <li key={link.label}>
                    {link.href.startsWith('#') ? (
                      <a href={link.href}>{link.label}</a>
                    ) : (
                      <Link href={link.href}>{link.label}</Link>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
        <p className={styles.tagline}>{tagline}</p>
        <p id="legal" className={styles.legal}>
          {legalNotice}
        </p>
        <p className={styles.copy}>© {year} Rheza. All rights reserved.</p>
      </div>
    </footer>
  );
}
