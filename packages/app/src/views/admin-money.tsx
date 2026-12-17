/**
 * The Money room: what was used on AI this month and how much of it
 * reached the hub, as a total, a chart of each day, and a grid of each
 * person's days; then every limit, each opened in place to change it.
 */
import { PageHeader } from '../kit/marks.tsx';
import { useState } from 'react';
import type { ViewOf } from '../../../hub/src/web/views.ts';
import type { MoneyHead, MoneyModel, Notice } from '../../../hub/src/web/money.ts';
import type { Chart, Grid } from '../../../hub/src/web/money-days.ts';
import { navigate } from '../lib/router.ts';
import { MoneyLimits } from './money-limits.tsx';

function Warn({ w }: { readonly w: NonNullable<MoneyModel['warn']> }) {
  const [why, setWhy] = useState(false);
  return (
    <p className="mn-notice warn mn-top" role="status">
      <b>{w.bold}</b> {w.line}{' '}
      {why ? (
        <span>{w.why}</span>
      ) : (
        <button className="link" type="button" onClick={() => setWhy(true)}>
          Why
        </button>
      )}
    </p>
  );
}

export function Bad({ n }: { readonly n: Notice }) {
  return (
    <p className="mn-notice bad">
      <b>{n.bold}</b> {n.line}{' '}
      {n.link ? (
        <a className="link" href={n.link.href}>
          {n.link.label}
        </a>
      ) : null}
    </p>
  );
}

function DayChart({ c }: { readonly c: Chart }) {
  const w = 100 / c.days.length;
  const bar = (cls: string, i: number, h: number, narrow: boolean) => <rect key={`${cls}${i}`} className={cls} x={(i * w + w * (narrow ? 0.3 : 0.12)).toFixed(2)} y={(100 - h).toFixed(2)} width={(w * (narrow ? 0.4 : 0.76)).toFixed(2)} height={h.toFixed(2)} />;
  return (
    <figure className="mn-chart">
      <svg viewBox="0 0 100 100" preserveAspectRatio="none" role="img" aria-label={c.label}>
        {c.days.flatMap((d, i) => [
          d.used !== undefined ? bar('mn-b-used', i, d.used, false) : null,
          d.rep !== undefined ? bar('mn-b-rep', i, d.rep, d.used !== undefined) : null,
          d.pace !== undefined ? bar('mn-b-pace', i, d.pace, false) : null,
        ])}
        {c.mark ? <line className="mn-mk" x1={c.mark.at} x2={c.mark.at} y1="0" y2="100" /> : null}
        {c.today !== undefined ? <line className="mn-mk today" x1={c.today} x2={c.today} y1="0" y2="100" /> : null}
      </svg>
      <div className="mn-axis">
        <span>{c.start}</span>
        {c.mark ? (
          <span className="mn-ax-mark" style={{ left: `${c.mark.at}%` }}>
            {c.mark.label}
          </span>
        ) : null}
        {c.today !== undefined ? (
          <span className="mn-ax-today" style={{ left: `${c.today}%` }}>
            Today, partial
          </span>
        ) : null}
        <span>{c.end}</span>
      </div>
      <div className="mn-legend">
        {c.legend.map((l) => (
          <span key={l.key}>
            <i className={`mn-k ${l.key}`} />
            {l.label}
          </span>
        ))}
      </div>
      {c.finding ? <p className="mn-finding">{c.finding}</p> : null}
    </figure>
  );
}

function DayGrid({ g }: { readonly g: Grid }) {
  const cols = { gridTemplateColumns: `repeat(${g.head.length},minmax(0,1fr))` };
  return (
    <>
      <div className="mn-grid">
        <div className="mn-gr mn-ghead" aria-hidden="true">
          <span className="mn-gn" />
          <span className="mn-gcells" style={cols}>
            {g.head.map((h) => (
              <span key={h.n} className={`mn-gh${h.mark ? ' mark' : ''}${h.show ? ' show' : ''}`}>
                {h.n}
              </span>
            ))}
          </span>
          <span className="mn-gt" />
        </div>
        {g.rows.map((r) => (
          <div key={r.name} className="mn-gr">
            <span className="mn-gn">{r.name}</span>
            <span className="mn-gcells" style={cols}>
              {r.cells.map((c, i) => (
                <span key={i} className={`mn-c${c.tone ? ` ${c.tone}` : ''}`} title={c.title} />
              ))}
            </span>
            <span className="mn-gt">{r.total}</span>
          </div>
        ))}
      </div>
      <div className="mn-legend">
        {g.legend.map((l) => (
          <span key={l.label}>
            <i className={`mn-k mn-kc${l.tone ? ` ${l.tone}` : ''}`} />
            {l.label}
          </span>
        ))}
      </div>
    </>
  );
}

/** The room's header on either tab: its name, the tabs on the same line, the month, and the tab's CSV. */
export function MoneyHeader({ m, tab }: { readonly m: MoneyHead; readonly tab: 'month' | 'jobs' }) {
  const at = (t: 'month' | 'jobs', month: string): string => `/admin/money?${t === 'jobs' ? 'tab=jobs&' : ''}month=${month}`;
  return (
    <PageHeader
      tile={{ form: 'icon', icon: 'coin' }}
      title="Money"
      actions={
        <>
          <nav className="mn-tabs" aria-label="Money">
            <a href={at('month', m.month)} aria-current={tab === 'month' ? 'page' : undefined}>
              Month
            </a>
            <a href={at('jobs', m.month)} aria-current={tab === 'jobs' ? 'page' : undefined}>
              Jobs
            </a>
          </nav>
          <div className="mn-tools">
            <span className="mn-pick">
              <select aria-label="Month" value={m.month} onChange={(e) => navigate(at(tab, e.target.value))}>
                {m.months.map((x) => (
                  <option key={x.key} value={x.key}>
                    {x.label}
                  </option>
                ))}
              </select>
              <span aria-hidden="true">&#9662;</span>
            </span>
            <a className="mn-btn" href={m.csv} download data-full>
              CSV
            </a>
          </div>
        </>
      }
    />
  );
}

export function AdminMoney({ view: v }: { readonly view: ViewOf<'admin-money'> }) {
  const m = v.money;
  return (
    <div className="adm mn">
      <MoneyHeader m={m} tab="month" />
      {m.warn ? <Warn w={m.warn} /> : null}
      <section className="mn-hero">
        <p className="mn-big">{m.hero.big}</p>
        <p className="mn-lede">{m.hero.lede}</p>
        <p className="mn-lede2">{m.hero.lede2}</p>
      </section>
      <DayChart c={m.chart} />
      <section className="mn-sec" aria-labelledby="mn-h-days">
        <h2 id="mn-h-days">{m.grid.title}</h2>
        <p className="mn-sub">{m.grid.sub}</p>
        <DayGrid g={m.grid} />
      </section>
      {m.notice ? <Bad n={m.notice} /> : null}
      <section className="mn-sec" id="limits" aria-labelledby="mn-h-limits">
        <h2 id="mn-h-limits">Limits</h2>
        <MoneyLimits m={m.limits} />
      </section>
      <p className="mn-foot">{m.foot}</p>
    </div>
  );
}
