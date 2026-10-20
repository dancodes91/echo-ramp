import { FaqAccordion } from './FaqAccordion';
import { about, cta, escrow, faqPage, finance, howItWorks, membership, pricing, ramp, settlement } from './content';
import { MagneticLink } from './MagneticLink';
import { CorridorList } from './sections/CorridorList';
import { EnquiryForm } from './sections/EnquiryForm';
import pages from './pages.module.css';
import ui from './ui.module.css';

function Hero({
  kicker,
  title,
  sub,
  primary,
  secondary,
}: {
  kicker: string;
  title: string;
  sub?: string;
  primary?: { href: string; label: string };
  secondary?: { href: string; label: string };
}) {
  return (
    <header className={pages.hero}>
      <div className={ui.wrap}>
        <p className={ui.eyebrow}>{kicker}</p>
        <h1>{title}</h1>
        {sub ? <p className={pages.sub}>{sub}</p> : null}
        {primary ? (
          <div className={pages.actions}>
            <MagneticLink href={primary.href}>{primary.label}</MagneticLink>
            {secondary ? (
              <MagneticLink href={secondary.href} variant="line">
                {secondary.label}
              </MagneticLink>
            ) : null}
          </div>
        ) : null}
      </div>
    </header>
  );
}

export function SettlementPage() {
  return (
    <>
      <Hero
        kicker={settlement.kicker}
        title={settlement.title}
        sub={settlement.sub}
        primary={cta.invitation}
      />
      <section className={ui.section}>
        <div className={ui.wrap}>
          <h2 className={ui.h2}>{settlement.why.title}</h2>
          <p className={ui.lede}>{settlement.why.body}</p>
          <div className={pages.grid}>
            {settlement.gets.map((item) => (
              <article key={item.title} className={pages.card}>
                <h3>{item.title}</h3>
                <p>{item.body}</p>
              </article>
            ))}
          </div>
          <div className={pages.block}>
            <h2 className={`${ui.h2} ${pages.wide}`}>{settlement.moves.title}</h2>
            <ol className={pages.steps}>
              {settlement.moves.steps.map((step, index) => (
                <li key={step} className={pages.step}>
                  <span className={pages.num}>{String(index + 1).padStart(2, '0')}</span>
                  <p>{step}</p>
                </li>
              ))}
            </ol>
          </div>
          <div className={pages.block}>
            <h2 className={ui.h2}>{settlement.price.title}</h2>
            <p className={ui.lede}>{settlement.price.body}</p>
            <div className={pages.actions}>
              <MagneticLink href={cta.pricing.href} variant="line">
                {cta.pricing.label}
              </MagneticLink>
            </div>
          </div>
        </div>
      </section>
    </>
  );
}

export function EscrowPage() {
  return (
    <>
      <Hero kicker={escrow.kicker} title={escrow.title} sub={escrow.sub} primary={cta.invitation} />
      <section className={ui.section}>
        <div className={ui.wrap}>
          <h2 className={ui.h2}>{escrow.old.title}</h2>
          <p className={ui.lede}>{escrow.old.body}</p>
          <div className={pages.grid}>
            {escrow.points.map((item) => (
              <article key={item.title} className={pages.card}>
                <h3>{item.title}</h3>
                <p>{item.body}</p>
              </article>
            ))}
          </div>
          <div className={pages.block}>
            <h2 className={ui.h2}>{escrow.finance.title}</h2>
            <p className={ui.lede}>{escrow.finance.body}</p>
            <div className={pages.actions}>
              <MagneticLink href={cta.finance.href} variant="line">
                {cta.finance.label}
              </MagneticLink>
            </div>
          </div>
          <div className={pages.block}>
            <h2 className={ui.h2}>{escrow.who.title}</h2>
            <p className={ui.lede}>{escrow.who.body}</p>
            <p className={pages.note}>{escrow.price}</p>
          </div>
        </div>
      </section>
    </>
  );
}

export function FinancePage() {
  return (
    <>
      <Hero kicker={finance.kicker} title={finance.title} sub={finance.sub} primary={cta.invitation} />
      <section className={ui.section}>
        <div className={ui.wrap}>
          <h2 className={ui.h2}>{finance.old.title}</h2>
          <p className={ui.lede}>{finance.old.body}</p>
          <div className={pages.tableWrap}>
            <table className={pages.table}>
              <thead>
                <tr>
                  <th>Product</th>
                  <th>For</th>
                  <th>How it works</th>
                </tr>
              </thead>
              <tbody>
                {finance.draws.map((row) => (
                  <tr key={row.product}>
                    <td>{row.product}</td>
                    <td>{row.who}</td>
                    <td>{row.how}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className={pages.grid}>
            {finance.points.map((item) => (
              <article key={item.title} className={pages.card}>
                <h3>{item.title}</h3>
                <p>{item.body}</p>
              </article>
            ))}
          </div>
          <div className={pages.block}>
            <h2 className={ui.h2}>{finance.pool.title}</h2>
            <p className={ui.lede}>{finance.pool.body}</p>
            <div className={pages.actions}>
              <MagneticLink href={cta.pool.href} variant="line">
                {cta.pool.label}
              </MagneticLink>
            </div>
          </div>
        </div>
      </section>
    </>
  );
}

export function RampPage() {
  return (
    <>
      <Hero kicker={ramp.kicker} title={ramp.title} sub={ramp.sub} />
      <section className={ui.section}>
        <div className={ui.wrap}>
          <h2 className={ui.h2}>{ramp.problem.title}</h2>
          <p className={ui.lede}>{ramp.problem.body}</p>
          <div className={pages.grid}>
            {ramp.sees.map((item) => (
              <article key={item.title} className={pages.card}>
                <h3>{item.title}</h3>
                <p>{item.body}</p>
              </article>
            ))}
          </div>
          <ul className={pages.list}>
            {ramp.takes.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
          <p className={pages.note}>{ramp.price}</p>
          <div className={pages.block}>
            <h2 className={ui.h2}>{ramp.contact.title}</h2>
            <p className={ui.lede}>{ramp.contact.body}</p>
            <EnquiryForm
              fields={ramp.fields}
              options={{ label: 'Platform type', values: ramp.platformTypes }}
              submitLabel={ramp.cta}
            />
          </div>
        </div>
      </section>
    </>
  );
}

export function HowPage() {
  return (
    <>
      <Hero kicker={howItWorks.kicker} title={howItWorks.title} sub={howItWorks.sub} />
      <section className={ui.section}>
        <div className={ui.wrap}>
          <h2 className={ui.h2}>{howItWorks.onboard.title}</h2>
          <p className={ui.lede}>{howItWorks.onboard.body}</p>
          <div className={pages.block}>
            <h2 className={`${ui.h2} ${pages.wide}`}>{howItWorks.roles.title}</h2>
            <div className={pages.tableWrap}>
              <table className={pages.table}>
                <thead>
                  <tr>
                    {howItWorks.roles.columns.map((column) => (
                      <th key={column}>{column}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {howItWorks.roles.rows.map((row) => (
                    <tr key={row[0]}>
                      {row.map((cell) => (
                        <td key={cell}>{cell}</td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
          <div className={pages.block}>
            <h2 className={ui.h2}>{howItWorks.commitments.title}</h2>
            <ol className={pages.steps}>
              {howItWorks.commitments.items.map((item, index) => (
                <li key={item} className={pages.step}>
                  <span className={pages.num}>{String(index + 1).padStart(2, '0')}</span>
                  <p>{item}</p>
                </li>
              ))}
            </ol>
          </div>
          <div className={pages.block}>
            <h2 className={ui.h2}>{howItWorks.compliance.title}</h2>
            <p className={ui.lede}>{howItWorks.compliance.body}</p>
          </div>
          <div className={pages.block}>
            <h2 className={ui.h2}>{howItWorks.compare.title}</h2>
            <div className={pages.tableWrap}>
              <table className={pages.table}>
                <thead>
                  <tr>
                    <th>Traditionally</th>
                    <th>With Rheza</th>
                  </tr>
                </thead>
                <tbody>
                  {howItWorks.compare.rows.map((row) => (
                    <tr key={row[0]}>
                      <td>{row[0]}</td>
                      <td>{row[1]}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </section>
    </>
  );
}

export function PricingPage() {
  return (
    <>
      <Hero kicker={pricing.kicker} title={pricing.title} sub={pricing.sub} primary={cta.invitation} />
      <section className={ui.section}>
        <div className={ui.wrap}>
          <div className={pages.tableWrap}>
            <table className={pages.table}>
              <thead>
                <tr>
                  {pricing.columns.map((column) => (
                    <th key={column}>{column}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {pricing.rows.map((row) => (
                  <tr key={row[0]}>
                    <td>{row[0]}</td>
                    <td className={pages.rate}>{row[1]}</td>
                    <td>{row[2]}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className={pages.note}>{pricing.note}</p>
          <div className={pages.block}>
            <h2 className={ui.h2}>What we never charge for</h2>
            <ul className={pages.list}>
              {pricing.never.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
          </div>
        </div>
      </section>
    </>
  );
}

export function MembershipPage() {
  return (
    <>
      <Hero kicker={membership.kicker} title={membership.title} sub={membership.sub} />
      <section className={ui.section}>
        <div className={ui.wrap}>
          <h2 className={ui.h2}>{membership.why.title}</h2>
          <p className={ui.lede}>{membership.why.body}</p>
          <div className={pages.block}>
            <h2 className={`${ui.h2} ${pages.wide}`}>{membership.serve.title}</h2>
            <div className={pages.grid}>
              {membership.serve.items.map((item) => (
                <article key={item.title} className={pages.card}>
                  <h3>{item.title}</h3>
                  <p>{item.body}</p>
                </article>
              ))}
            </div>
            <p className={pages.note}>{membership.serve.note}</p>
          </div>
          <div className={pages.block}>
            <h2 className={ui.h2}>{membership.invite.title}</h2>
            <p className={ui.lede}>{membership.invite.body}</p>
          </div>
          <div className={pages.block}>
            <h2 className={`${ui.h2} ${pages.wide}`}>Corridors</h2>
            <CorridorList />
          </div>
          <div className={pages.block}>
            <h2 className={ui.h2}>{membership.accept.title}</h2>
            <ol className={pages.steps}>
              {membership.accept.steps.map((step, index) => (
                <li key={step} className={pages.step}>
                  <span className={pages.num}>{String(index + 1).padStart(2, '0')}</span>
                  <p>{step}</p>
                </li>
              ))}
            </ol>
            <p className={pages.note}>{membership.accept.note}</p>
            <div className={pages.actions}>
              <MagneticLink href={cta.signIn.href} variant="line">
                {cta.memberSignIn.label}
              </MagneticLink>
            </div>
          </div>
        </div>
      </section>
    </>
  );
}

export function AboutPage() {
  return (
    <>
      <Hero kicker={about.kicker} title={about.title} />
      <section className={ui.section}>
        <div className={ui.wrap}>
          <h2 className={ui.h2}>{about.why.title}</h2>
          {about.why.paragraphs.map((paragraph) => (
            <p key={paragraph.slice(0, 24)} className={ui.lede}>
              {paragraph}
            </p>
          ))}
          <div className={pages.grid}>
            {about.principles.map((item) => (
              <article key={item.title} className={pages.card}>
                <h3>{item.title}</h3>
                <p>{item.body}</p>
              </article>
            ))}
          </div>
          <div className={pages.block}>
            <h2 className={ui.h2}>{about.company.title}</h2>
            <p className={ui.lede}>{about.company.body}</p>
            <p className={ui.lede}>{about.founder}</p>
          </div>
          <div className={pages.block}>
            <h2 className={ui.h2}>{about.contact.title}</h2>
            <p className={ui.lede}>{about.contact.members}</p>
            <p className={pages.note}>{about.contact.platforms}</p>
            <p className={pages.note}>{about.contact.press}</p>
          </div>
        </div>
      </section>
    </>
  );
}

export function FaqPage() {
  return (
    <>
      <Hero kicker={faqPage.kicker} title={faqPage.title} />
      <FaqAccordion />
    </>
  );
}
