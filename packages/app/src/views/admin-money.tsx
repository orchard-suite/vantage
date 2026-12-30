/** What the two pages of AI money past the Control room share (VAN-5048): what jobs cost, and every limit, each limit opened in place to change it. */
import type { ReactNode } from 'react';
import type { ViewOf } from '../../../hub/src/web/views.ts';
import type { MoneyHead, Notice } from '../../../hub/src/web/money.ts';
import { MONEY_JOBS, MONEY_LIMITS } from '../../../hub/src/web/money-paths.ts';
import { PageHeader } from '../kit/marks.tsx';
import { navigate } from '../lib/router.ts';
import { MoneyLimits } from './money-limits.tsx';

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

/** Either page's header: its name, the two pages on the same line, and its own tools. */
function Header({ on, tools }: { readonly on: 'jobs' | 'limits'; readonly tools?: ReactNode }) {
  return (
    <PageHeader
      tile={{ form: 'icon', icon: 'coin' }}
      title={on === 'jobs' ? 'What jobs cost' : 'Every limit'}
      actions={
        <>
          <nav className="mn-tabs" aria-label="Money">
            <a href={MONEY_JOBS} aria-current={on === 'jobs' ? 'page' : undefined}>
              Jobs
            </a>
            <a href={MONEY_LIMITS} aria-current={on === 'limits' ? 'page' : undefined}>
              Limits
            </a>
          </nav>
          {tools}
        </>
      }
    />
  );
}

export function JobsHeader({ m }: { readonly m: MoneyHead }) {
  return (
    <Header
      on="jobs"
      tools={
        <div className="mn-tools">
          <span className="mn-pick">
            <select aria-label="Month" value={m.month} onChange={(e) => navigate(`${MONEY_JOBS}&month=${e.target.value}`)}>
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
      }
    />
  );
}

export function AdminMoneyLimits({ view: v }: { readonly view: ViewOf<'admin-money-limits'> }) {
  return (
    <div className="adm mn">
      <Header on="limits" />
      <MoneyLimits m={v.limits} />
    </div>
  );
}
