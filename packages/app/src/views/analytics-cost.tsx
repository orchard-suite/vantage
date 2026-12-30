/**
 * What AI cost on Analytics, as web/analytics-cost.ts lays it out: the
 * week's total, building beside talking each day and over twelve weeks,
 * and the week by person and by space.
 */
import type { CostBars, CostChart, CostModel } from '../../../hub/src/web/analytics-cost.ts';

function Chart({ c }: { readonly c: CostChart }) {
  return (
    <div>
      <h3>{c.title}</h3>
      <div className="an-plot" role="img" aria-label={`${c.title}. ${c.cols.map((x) => x.title).join('. ')}`}>
        {c.ticks.map((t) => (
          <div key={t.at} className="tick" style={{ bottom: `${t.at}%` }}>
            <span>{t.label}</span>
          </div>
        ))}
        <div className="cols">
          {c.cols.map((x) => (
            <div key={x.title} title={x.title}>
              {x.building ? <i className="building" style={{ height: `${x.building}%` }} /> : null}
              {x.talking ? <i className="talking" style={{ height: `${x.talking}%` }} /> : null}
              {x.unreported ? <i className="unreported" style={{ height: `${x.unreported}%` }} /> : null}
            </div>
          ))}
        </div>
      </div>
      <div className="an-axis" aria-hidden="true">
        {c.cols.map((x) => (
          <span key={x.title}>{x.label}</span>
        ))}
      </div>
    </div>
  );
}

function Bars({ b }: { readonly b: CostBars }) {
  return (
    <div>
      <h3>{b.title}</h3>
      <div className="an-rows">
        {b.rows.map((r) => (
          <div key={r.title} title={r.title}>
            <span>{r.name}</span>
            <div className="t">
              {r.building ? <i className="building" style={{ width: `${r.building}%` }} /> : null}
              {r.talking ? <i className="talking" style={{ width: `${r.talking}%` }} /> : null}
              {r.unreported ? <i className="unreported" style={{ width: `${r.unreported}%` }} /> : null}
            </div>
            <b>{r.total}</b>
          </div>
        ))}
      </div>
    </div>
  );
}

export function CostBox({ c }: { readonly c: CostModel }) {
  return (
    <section className="runs-box an-cost">
      <h2>What AI cost</h2>
      <p className="big">{c.big}</p>
      <p className="line">{c.line}</p>
      {c.talks ? (
        <p className="an-key">
          <span>
            <i className="building" />
            Building
          </span>
          <span>
            <i className="talking" />
            Talking
          </span>
          {c.blank ? (
            <span>
              <i className="unreported" />
              Not reported
            </span>
          ) : null}
        </p>
      ) : null}
      <div className="an-two">
        {c.charts.map((x) => (
          <Chart key={x.title} c={x} />
        ))}
      </div>
      {c.bars.length ? (
        <div className="an-two">
          {c.bars.map((x) => (
            <Bars key={x.title} b={x} />
          ))}
        </div>
      ) : null}
      {c.foot ? <p className="foot">{c.foot}</p> : null}
    </section>
  );
}
