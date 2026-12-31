/**
 * The Money room's Jobs tab: what jobs spent this month, a bar for each day
 * split by job, each day the spend jumped with why, and every job with its
 * runs a day and what each run cost against its usual.
 */
import type { ViewOf } from '../../../hub/src/web/views.ts';
import type { Bit, JobRowModel, JobsChart, MoveModel, Spark } from '../../../hub/src/web/money-jobs.ts';
import { Bad, JobsHeader, MonthTools } from './admin-money.tsx';

const LETTER = { version: 'V', runs: 'R', costlier: 'C' } as const;
const CAUSE_WORDS = { version: 'a new version', runs: 'more runs', costlier: 'costlier runs' } as const;

export function Bits({ bits }: { readonly bits: readonly Bit[] }) {
  return (
    <>
      {bits.map((b, i) => (b.b ? <b key={i}>{b.text}</b> : <span key={i}>{b.text}</span>))}
    </>
  );
}

const seriesClass = (s: number | undefined): string => (s === undefined || s < 0 ? 'mj-s-rest' : `mj-s${s}`);

function StackChart({ c }: { readonly c: JobsChart }) {
  const w = 100 / c.days;
  return (
    <figure className="mn-chart mj-chart">
      <div className="mj-plot">
        <div className="mj-flags" aria-hidden="true">
          {c.flags.map((f) => (
            <span key={f.x} className={`mj-flag ${f.cause}`} style={{ left: `${(f.x + 0.5) * w}%` }}>
              {LETTER[f.cause]}
            </span>
          ))}
        </div>
        <div className="mj-area">
          {c.ticks.map((t) => (
            <span key={t.label} className="mj-tick" style={{ bottom: `${t.at}%` }}>
              {t.label}
            </span>
          ))}
          <svg viewBox="0 0 100 100" preserveAspectRatio="none" role="img" aria-label={c.label}>
            {c.ticks.map((t) => (
              <line key={t.label} className="mj-grid" x1="0" x2="100" y1={100 - t.at} y2={100 - t.at} />
            ))}
            {c.stacks.flatMap((stack, i) => {
              let y = 100;
              return stack.map((part, k) => {
                y -= part.h;
                return <rect key={`${i}-${k}`} className={seriesClass(part.s)} x={(i * w + w * 0.18).toFixed(2)} y={y.toFixed(2)} width={(w * 0.64).toFixed(2)} height={part.h.toFixed(2)} />;
              });
            })}
            {c.today !== undefined ? <line className="mn-mk today" x1={c.today} x2={c.today} y1="0" y2="100" /> : null}
          </svg>
        </div>
      </div>
      <div className="mn-axis mj-axis">
        <span>{c.start}</span>
        {c.today !== undefined ? (
          <span className={`mn-ax-today mj-today${c.today > 88 ? ' end' : ''}`} style={{ left: `${c.today}%` }}>
            Today
          </span>
        ) : null}
        {/* Today stands for the last day once it is beside it. */}
        <span>{c.today !== undefined && c.today > 88 ? '' : c.end}</span>
      </div>
      <div className="mn-legend">
        {c.legend.map((l) => (
          <span key={l.label}>
            <i className={`mn-k ${seriesClass(l.s)}`} />
            {l.label}
          </span>
        ))}
        {c.causes.map((k) => (
          <span key={k}>
            <i className={`mj-flag mj-key ${k}`}>{LETTER[k]}</i>
            {CAUSE_WORDS[k]}
          </span>
        ))}
      </div>
    </figure>
  );
}

/** Each priced run as a dot by its day, against the job's usual and its versions. */
export function CostSpark({ s, series, w = 170, h = 34 }: { readonly s: Spark; readonly series?: number; readonly w?: number; readonly h?: number }) {
  const dx = w / s.days;
  const y = (v: number): number => (v > s.top ? 4 : h - 3 - (v / s.top) * (h - 8));
  return (
    <svg className="mj-spark" width={w} height={h} viewBox={`0 0 ${w} ${h}`} aria-hidden="true">
      {s.versions.map((v) => (
        <line key={v.x} className={v.dear ? 'mj-ver dear' : 'mj-ver'} x1={(v.x + 0.5) * dx} x2={(v.x + 0.5) * dx} y1="0" y2={h} />
      ))}
      <line className="mj-usual" x1="0" x2={w} y1={y(s.usual)} y2={y(s.usual)} />
      {s.points.map((p, i) => (
        <circle key={i} className={p.y > s.top || p.y > s.usual * 3 ? 'mj-dot dear' : `mj-dot ${seriesClass(series)}`} cx={(p.x + 0.5) * dx} cy={y(p.y)} r={p.y > s.top ? 3 : 2} />
      ))}
    </svg>
  );
}

/** Runs each day as small bars. */
export function RunsSpark({ days, perDay, series, w = 120, h = 26 }: { readonly days: number; readonly perDay: readonly number[]; readonly series?: number; readonly w?: number; readonly h?: number }) {
  const dx = w / days;
  const top = Math.max(1, ...perDay);
  return (
    <svg className="mj-spark" width={w} height={h} viewBox={`0 0 ${w} ${h}`} aria-hidden="true">
      {perDay.map((n, i) => (n ? <rect key={i} className={seriesClass(series)} x={i * dx + 0.5} y={h - Math.max(1.5, (n / top) * (h - 2))} width={Math.max(1, dx - 1.5)} height={Math.max(1.5, (n / top) * (h - 2))} rx="1" /> : <rect key={i} className="mj-none" x={i * dx + 0.5} y={h - 1} width={Math.max(1, dx - 1.5)} height="1" />))}
    </svg>
  );
}

function Move({ m }: { readonly m: MoveModel }) {
  return (
    <li className="mj-mv">
      <span className="mj-d">{m.day}</span>
      <div>
        <div className="mj-t">
          {m.href ? <a href={m.href}>{m.name}</a> : m.name} <span className={`mj-tag ${m.cause}`}>{m.tag}</span>
        </div>
        <div className="mj-s">
          <Bits bits={m.line} />
        </div>
      </div>
      <div>{m.spark ? <CostSpark s={m.spark} {...(m.series !== undefined ? { series: m.series } : {})} /> : null}</div>
    </li>
  );
}

const Week = ({ r }: { readonly r: JobRowModel }) => <span className={r.week.up ? 'mj-up' : 'mj-flat'}>{r.week.text === 'none' ? '–' : r.week.text}</span>;

function Rows({ rows }: { readonly rows: readonly JobRowModel[] }) {
  return (
    <>
      <table className="mj-table">
        <thead>
          <tr>
            <th>Job</th>
            <th>Runs a day</th>
            <th className="r">Times</th>
            <th className="r">Spent</th>
            <th>Cost each time</th>
            <th className="r">Usual</th>
            <th className="r">This week</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.href}>
              <td>
                <a className="mj-jn" href={r.href}>
                  {r.name}
                </a>
                <div className="mj-js">{r.when}</div>
              </td>
              <td>
                <RunsSpark days={r.spark.days} perDay={r.perDay} {...(r.series !== undefined ? { series: r.series } : {})} />
              </td>
              <td className="r">{r.runs}</td>
              <td className="r">{r.spent}</td>
              <td>
                <CostSpark s={r.spark} w={120} h={26} {...(r.series !== undefined ? { series: r.series } : {})} />
              </td>
              <td className="r">{r.usual}</td>
              <td className="r">
                <Week r={r} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <ul className="mj-list">
        {rows.map((r) => (
          <li key={r.href}>
            <div className="mj-l1">
              <a className="mj-jn" href={r.href}>
                {r.name}
              </a>
              <b>{r.spent}</b>
            </div>
            <div className="mj-js">{r.when}</div>
            <div className="mj-sp">
              <div>
                <RunsSpark days={r.spark.days} perDay={r.perDay} w={150} {...(r.series !== undefined ? { series: r.series } : {})} />
                <span>Runs a day · {r.runs}</span>
              </div>
              <div>
                <CostSpark s={r.spark} w={150} h={26} {...(r.series !== undefined ? { series: r.series } : {})} />
                <span>
                  Each time · usual {r.usual} · <Week r={r} />
                </span>
              </div>
            </div>
          </li>
        ))}
      </ul>
    </>
  );
}

export function AdminMoneyJobs({ view: v }: { readonly view: ViewOf<'admin-money-jobs'> }) {
  const j = v.jobs;
  return (
    <div className="adm mn">
      <JobsHeader tabs={v.tabs} />
      {j.notice ? <Bad n={j.notice} /> : null}
      <div className="mj-top">
        <section className="mn-hero">
          <p className="mn-big">{j.hero.big}</p>
          <p className="mn-lede">{j.hero.lede}</p>
          <p className="mn-lede2">{j.hero.lede2}</p>
        </section>
        <MonthTools m={v.money} />
      </div>
      <StackChart c={j.chart} />
      {j.moves.length ? (
        <section className="mn-sec" aria-labelledby="mj-h-moves">
          <h2 id="mj-h-moves">What moved spend</h2>
          <p className="mn-sub">Each jump, and why: a new version that costs more each time, more runs at the usual price, or costlier runs on the same version. Each dot is what one start cost; the gray line is the job's usual; dashes are new versions.</p>
          <ul className="mj-moves">
            {j.moves.map((m) => (
              <Move key={`${m.day}${m.name}`} m={m} />
            ))}
          </ul>
        </section>
      ) : null}
      {j.rows.length ? (
        <section className="mn-sec" aria-labelledby="mj-h-jobs">
          <h2 id="mj-h-jobs">Each job</h2>
          <p className="mn-sub">How often it ran each day, and what each time cost against the job's usual. Sorted by spend. Click a job to see each time it ran.</p>
          <Rows rows={j.rows} />
        </section>
      ) : null}
    </div>
  );
}
