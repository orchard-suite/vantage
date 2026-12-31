/** What the two pages of AI money past the Control room share (VAN-5048): what jobs cost, and every limit, each limit opened in place to change it. */
import type { ViewOf } from '../../../hub/src/web/views.ts';
import type { MoneyHead, Notice } from '../../../hub/src/web/money.ts';
import { MONEY_JOBS, MONEY_LIMITS } from '../../../hub/src/web/money-paths.ts';
import { tabsAt } from '../../../hub/src/web/settings-model.ts';
import type { ViewTab } from '../../../hub/src/web/view-tabs.ts';
import { PageHeader } from '../kit/marks.tsx';
import { ViewTabs } from '../kit/view-tabs.tsx';
import { navigate } from '../lib/router.ts';
import { MoneyLimits } from './money-limits.tsx';
import { TabHead } from './sprout-tabs.tsx';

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

/** What jobs cost, beside the Jobs room's own tabs, with its month and its file. */
export function JobsHeader({ m, tabs }: { readonly m: MoneyHead; readonly tabs: readonly ViewTab[] }) {
  return (
    <PageHeader
      tile={{ form: 'icon', icon: 'play' }}
      title="Jobs"
      bar
      actions={
        <>
          <ViewTabs label="Jobs" tabs={tabs} />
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
        </>
      }
    />
  );
}

export function AdminMoneyLimits({ view: v }: { readonly view: ViewOf<'admin-money-limits'> }) {
  return (
    <div className="adm mn">
      <TabHead tabs={tabsAt(MONEY_LIMITS)} inBar name="Limits" title="Every limit" />
      <MoneyLimits m={v.limits} />
    </div>
  );
}
