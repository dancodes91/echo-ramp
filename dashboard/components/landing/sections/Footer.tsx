import { footerColumns, legalPlaceholder } from '../content';
import ui from '../ui.module.css';
import styles from './Footer.module.css';

export function Footer() {
  const year = new Date().getFullYear();

  return (
    <footer className={styles.footer}>
      <div className={ui.wrap}>
        <div className={styles.grid}>
          <a href="#top" aria-label="Rheza, home">
            <img className={styles.logo} src="/branding/rheza_lockup_colour_dark.svg" alt="" width={128} height={28} />
          </a>
          {footerColumns.map((column) => (
            <div key={column.title} className={styles.column}>
              <p>{column.title}</p>
              <ul>
                {column.links.map((link) => (
                  <li key={link.label}>
                    <a href={link.href}>{link.label}</a>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
        <p id="legal" className={styles.legal}>
          {legalPlaceholder}
        </p>
        <p className={styles.copy}>© {year} Rheza</p>
      </div>
    </footer>
  );
}
