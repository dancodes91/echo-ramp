'use client';

import { useState } from 'react';

import { faqPage } from './content';
import styles from './sections/Faq.module.css';
import ui from './ui.module.css';

export function FaqAccordion() {
  const [openId, setOpenId] = useState<string | null>(faqPage.items[0].id);

  const toggle = (id: string) => {
    setOpenId((current) => (current === id ? null : id));
  };

  return (
    <section className={ui.section} aria-labelledby="faq-title">
      <div className={ui.wrap}>
        <h2 id="faq-title" className={ui.h2}>
          Answers
        </h2>
        <div className={styles.list}>
          {faqPage.items.map((item) => {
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
                <div id={panelId} className={styles.panel} data-open={open ? 'true' : 'false'}>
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
