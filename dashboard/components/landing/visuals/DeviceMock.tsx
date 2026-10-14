import { chapters } from '../content';
import styles from './DeviceMock.module.css';

export function DeviceMock() {
  return (
    <div className={styles.device} data-device>
      <div className={styles.screen}>
        {chapters.map((chapter) => (
          <article key={chapter.id} className={styles.state} data-device-state={chapter.id}>
            <div>
              <p className={styles.kicker}>{chapter.status}</p>
              <p className={styles.amount}>{chapter.amount}</p>
              <p className={styles.meta}>{chapter.meta}</p>
            </div>
            <p className={chapter.id === 'cash' ? `${styles.status} ${styles.confirmed}` : styles.status}>
              {chapter.id === 'cash' ? <Check /> : null}
              {chapter.status}
            </p>
          </article>
        ))}
      </div>
    </div>
  );
}

function Check() {
  return (
    <svg className={styles.check} viewBox="0 0 24 24" aria-hidden="true" data-check>
      <path d="M5 12.5 9.2 17 19 7" />
    </svg>
  );
}
