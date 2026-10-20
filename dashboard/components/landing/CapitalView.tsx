'use client';

import { useState } from 'react';

import { capital } from './content';
import { MagneticLink } from './MagneticLink';
import { EnquiryForm } from './sections/EnquiryForm';
import pages from './pages.module.css';
import ui from './ui.module.css';

export function CapitalView() {
  const [open, setOpen] = useState(false);

  if (!open) {
    return (
      <div className={ui.wrap}>
        <div className={pages.gate}>
          <h1>{capital.kicker}</h1>
          <p>{capital.gate}</p>
          <div className={pages.actions}>
            <button type="button" onClick={() => setOpen(true)}>
              {capital.confirm}
            </button>
            <MagneticLink href="/" variant="line">
              {capital.leave}
            </MagneticLink>
          </div>
        </div>
      </div>
    );
  }

  return (
    <>
      <header className={pages.hero}>
        <div className={ui.wrap}>
          <p className={ui.eyebrow}>{capital.kicker}</p>
          <h1>{capital.title}</h1>
          <p className={pages.sub}>{capital.sub}</p>
        </div>
      </header>
      <section className={ui.section}>
        <div className={ui.wrap}>
          <div className={pages.grid}>
            {capital.structure.map((item) => (
              <article key={item.title} className={pages.card}>
                <h3>{item.title}</h3>
                <p>{item.body}</p>
              </article>
            ))}
          </div>
          <div className={pages.block}>
            <h2 className={ui.h2}>{capital.protection.title}</h2>
            <ol className={pages.steps}>
              {capital.protection.items.map((item, index) => (
                <li key={item} className={pages.step}>
                  <span className={pages.num}>{String(index + 1).padStart(2, '0')}</span>
                  <p>{item}</p>
                </li>
              ))}
            </ol>
          </div>
          <div className={pages.block}>
            <h2 className={ui.h2}>{capital.liquidity.title}</h2>
            <p className={ui.lede}>{capital.liquidity.body}</p>
          </div>
          <div className={pages.block}>
            <h2 className={ui.h2}>{capital.transparency.title}</h2>
            <p className={ui.lede}>{capital.transparency.body}</p>
          </div>
          <div className={pages.block}>
            <h2 className={ui.h2}>{capital.enquiry.title}</h2>
            <p className={ui.lede}>{capital.enquiry.body}</p>
            <EnquiryForm
              fields={capital.fields}
              options={{ label: 'Investor type', values: capital.investorTypes }}
              submitLabel={capital.cta}
            />
            <p className={pages.note}>{capital.notice}</p>
          </div>
        </div>
      </section>
    </>
  );
}
