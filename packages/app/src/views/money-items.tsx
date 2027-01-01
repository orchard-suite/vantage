/** What builders' work on each item cost in a month, and how much one stretch of work may take (VAN-5106): the one page that says both, for admins alone. */
import type { ViewOf } from '../../../hub/src/web/views.ts';
import { MONEY_ITEMS } from '../../../hub/src/web/money-paths.ts';
import { tabsAt } from '../../../hub/src/web/settings-model.ts';
import { sproutHref } from '../../../hub/src/web/sprout-paths.ts';
import { navigate } from '../lib/router.ts';
import { TabHead } from './sprout-tabs.tsx';

const CAPS = `${sproutHref('limits')}#answer`;

export function AdminMoneyItems({ view: v }: { readonly view: ViewOf<'admin-money-items'> }) {
  const month = (
    <span className="mn-pick">
      <select aria-label="Month" value={v.month} onChange={(e) => navigate(v.months.find((m) => m.key === e.target.value)?.href ?? MONEY_ITEMS)}>
        {v.months.map((m) => (
          <option key={m.key} value={m.key}>
            {m.label}
          </option>
        ))}
      </select>
      <span aria-hidden="true">&#9662;</span>
    </span>
  );
  return (
    <div className="adm mn mi-page">
      <TabHead tabs={tabsAt(MONEY_ITEMS)} inBar name="Limits" title="Money, by work item" actions={month} />
      <section className="mn-sec mi" aria-label="Money, by work item">
        {v.rows.length ? (
          <div className="mi-wrap">
            <table className="mi-t">
              <thead>
                <tr>
                  {['Work item', 'Worked', 'Long stretches', 'Restarts', 'Spent'].map((h) => (
                    <th key={h} scope="col">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {v.rows.map((r) => (
                  <tr key={r.id}>
                    <td>{r.href ? <a href={r.href} title={r.key}>{r.title}</a> : r.title}</td>
                    <td>{r.worked}</td>
                    <td>{r.long}</td>
                    <td>{r.restarts}</td>
                    <td>{r.spent}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="mn-sub">No builder worked on an item this month.</p>
        )}
      </section>
      <section className="mn-sec" aria-labelledby="mi-caps">
        <h2 id="mi-caps" className="mi-h">
          How much one stretch may take
        </h2>
        <div className="mi-caps">
          <a className="mi-cap" href={CAPS}>
            <span>A Sprout answer, USD</span>
            <b>{v.caps.answer}</b>
          </a>
          <a className="mi-cap" href={CAPS}>
            <span>A builder, USD</span>
            <b>{v.caps.builder}</b>
          </a>
        </div>
      </section>
    </div>
  );
}
