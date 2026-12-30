/**
 * One job's page under Money's Jobs tab: what it spent, every run's cost
 * with its versions, its runs each day, the hours it starts in, its latest
 * runs, and how it runs, opened in place from its three buttons.
 */
import { WriteError } from '../kit/controls.tsx';
import { PageHeader } from '../kit/marks.tsx';
import { useRef, useState, type FormEvent } from 'react';
import type { ViewOf } from '../../../hub/src/web/views.ts';
import type { JobChart, JobSettingsModel } from '../../../hub/src/web/money-job.ts';
import { useActs } from '../lib/acts.tsx';
import { useWrite } from '../lib/write.ts';
import { Bad } from './admin-money.tsx';
import { Bits } from './money-jobs.tsx';
import { GuideMark } from '../frame/guide-dock.tsx';

type Field = 'guidance' | 'budget' | 'cron';

function Chart({ c }: { readonly c: JobChart }) {
  const left = (x: number): string => `${(x / c.days) * 100}%`;
  const up = (y: number): string => `${(Math.min(y, c.top) / c.top) * 100}%`;
  const most = Math.max(1, ...c.perDay);
  return (
    <figure className="mj-job">
      <div className="mj-runs" role="img" aria-label="What it cost each time this month">
        {c.ticks.map((t) => (
          <span key={t.label} className="mj-jt" style={{ bottom: `${t.at}%` }}>
            <i>{t.label}</i>
          </span>
        ))}
        {c.versions.map((v) => (
          <span key={v.x} className={v.label ? 'mj-jv dear' : 'mj-jv'} style={{ left: left(v.x + 0.5) }}>
            {v.label ? <b>{v.label}</b> : null}
          </span>
        ))}
        <span className="mj-ju" style={{ bottom: up(c.usual), width: c.today !== undefined ? left(c.today) : '100%' }}>
          <i>usual ${c.usual.toFixed(2)}</i>
        </span>
        {c.runs.map((r, i) =>
          r.y === null ? (
            <span key={i} className="mj-jd none" style={{ left: left(r.x), bottom: '0%' }} />
          ) : r.y > c.top ? (
            <span key={i} className="mj-jd dear" style={{ left: left(r.x), bottom: '100%' }}>
              <b>${r.y.toFixed(2)}</b>
            </span>
          ) : (
            <span key={i} className="mj-jd" style={{ left: left(r.x), bottom: up(r.y) }} />
          ),
        )}
      </div>
      <div className="mj-per" aria-label="Runs each day">
        <span className="mj-pl">times</span>
        {c.perDay.map((n, i) =>
          n ? (
            <span key={i} className="mj-pb" style={{ left: left(i + 0.2), width: `${(0.6 / c.days) * 100}%`, height: `${(n / most) * 100}%` }}>
              <i>{n}</i>
            </span>
          ) : null,
        )}
      </div>
      <div className="mn-axis mj-axis">
        <span>{c.start}</span>
        {c.today !== undefined ? (
          <span className="mn-ax-today mj-today" style={{ left: left(c.today) }}>
            Today
          </span>
        ) : null}
        <span>{c.end}</span>
      </div>
    </figure>
  );
}

const HOURS = [0, 6, 12, 18];
function Hours({ hours }: { readonly hours: readonly number[] }) {
  const most = Math.max(1, ...hours);
  return (
    <div className="mj-hours" aria-label="The hours it starts in">
      <span className="mj-pl">when</span>
      <div className="mj-hcells">
        {hours.map((n, h) => (
          <span key={h} className={n ? 'mj-h on' : 'mj-h'} style={n ? { opacity: Math.max(0.2, n / most) } : undefined} title={`${n} time${n === 1 ? '' : 's'} at ${h % 12 || 12} ${h < 12 ? 'AM' : 'PM'}`} />
        ))}
      </div>
      <div className="mj-hlabels" aria-hidden="true">
        {HOURS.map((h) => (
          <span key={h} style={{ left: `${(h / 24) * 100}%` }}>
            {h % 12 || 12} {h < 12 ? 'AM' : 'PM'}
          </span>
        ))}
      </div>
    </div>
  );
}

function HowItRuns({ s, focus }: { readonly s: JobSettingsModel; readonly focus: Field }) {
  const w = useWrite();
  const { say } = useActs();
  const form = useRef<HTMLFormElement>(null);
  const submit = (e: FormEvent<HTMLFormElement>): void => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const text = (k: string): string => String(f.get(k) ?? '');
    const cron = 'cron' in s.schedule ? text('cron').trim() : '';
    const body = { acts: text('acts'), model: text('model') || null, budget: text('budget') === '' ? null : { amount: Number(text('budget')), per: text('per') || '30d' }, guidance: text('guidance'), ...('cron' in s.schedule && cron && cron !== s.schedule.cron ? { trigger: { on: 'schedule', cron } } : {}) };
    // A job is its template: the change goes to every space it is installed in.
    // One at a time, each its own write; the page reads again after the last.
    const save = async (): Promise<boolean> => {
      for (const [n, id] of s.ids.entries()) if (!(await w.run('PATCH', `/api/v1/installs/${encodeURIComponent(id)}`, body, n < s.ids.length - 1 ? () => undefined : undefined))) return false;
      return true;
    };
    void save().then((ok) => say(ok ? 'Saved. It applies the next time it runs.' : 'That did not save.'));
  };
  return (
    <form ref={form} className="mn-open mj-how" onSubmit={submit}>
      <h2>
        How it runs <GuideMark at="agents-alone#job-settings" />
      </h2>
      <p className="mn-sub">Each button opens this. A change applies the next time it runs{s.ids.length > 1 ? `, in all ${s.ids.length} spaces it runs in` : ''}.</p>
      <div className="mj-fields">
        <label>
          <span>Acts</span>
          <select className="field" name="acts" defaultValue={s.acts}>
            <option value="suggest">Suggests changes</option>
            <option value="do">Makes changes</option>
          </select>
        </label>
        <label>
          <span>Model</span>
          <select className="field" name="model" defaultValue={s.model ?? ''}>
            <option value="">The template's own{s.own ? ` (${s.own})` : ''}</option>
            {s.models.map((m) => (
              <option key={m} value={m}>
                {m}
              </option>
            ))}
          </select>
        </label>
        <label>
          <span>Budget, USD</span>
          <input className="field" type="number" min={0} step={1} name="budget" defaultValue={s.budget ?? ''} placeholder="No budget of its own" autoFocus={focus === 'budget'} />
        </label>
        <label>
          <span>Per</span>
          <input className="field" name="per" defaultValue={s.per} pattern="[1-9][0-9]{0,3}[dh]" title="Whole days or hours, such as 7d or 36h" />
        </label>
        <label>
          <span>Instructions it adds</span>
          <textarea className="field" name="guidance" rows={3} maxLength={4000} defaultValue={s.guidance} placeholder="Added to the job's own instructions each time it runs here." autoFocus={focus === 'guidance'} />
        </label>
        <label>
          <span>Schedule</span>
          {'cron' in s.schedule ? (
            <span className="mj-cron">
              <input className="field" name="cron" defaultValue={s.schedule.cron} autoFocus={focus === 'cron'} aria-describedby="mj-cron-words" />
              <small id="mj-cron-words">{s.schedule.words}</small>
            </span>
          ) : (
            <span className="mj-sched">{s.schedule.words}</span>
          )}
        </label>
      </div>
      <div className="mn-acts">
      <button className="mn-btn primary" type="submit" disabled={w.busy}>
        Save
      </button>
      <WriteError text={w.error ?? null} />
                </div>
    </form>
  );
}

export function AdminMoneyJob({ view: v }: { readonly view: ViewOf<'admin-money-job'> }) {
  const j = v.job;
  const [open, setOpen] = useState<Field | null>(null);
  return (
    <div className="adm mn">
      <PageHeader
        tile={{ form: 'icon', icon: 'play' }}
        above={
          <a className="link" href={j.back}>
            ‹ What jobs cost
          </a>
        }
        title={j.name}
        sub={[j.line]}
        {...(j.settings
          ? {
              actions: (
                <div className="mn-acts">
                    {(
                      [
                        ['guidance', 'Its instructions'],
                        ['budget', 'Set a budget'],
                        ['cron', 'Change schedule'],
                      ] as const
                    ).map(([f, label]) => (
                      <button key={f} type="button" className={`mn-btn${open === f ? ' on' : ''}`} aria-expanded={open === f} onClick={() => setOpen(open === f ? null : f)}>
                        {label}
                      </button>
                    ))}
                  </div>
              ),
            }
          : {})}
      />
      {j.settings && open ? <HowItRuns key={open} s={j.settings} focus={open} /> : null}
      {j.notice ? <Bad n={j.notice} /> : null}
      <section className="mn-sec">
        <p className="mn-lede mj-sum">
          <Bits bits={j.summary} />
        </p>
        <h2>
          What it cost each time <GuideMark at="agents-alone#job-cost" />
        </h2>
        <p className="mn-sub">A red dashed line is a version that cost more than usual. Gray dashes are other versions. Hollow dots had no price.</p>
        <Chart c={j.chart} />
        <Hours hours={j.hours} />
      </section>
      {j.latest.length ? (
        <section className="mn-sec">
          <h2>The last times it ran</h2>
          <table className="mj-table mj-latest">
            <thead>
              <tr>
                <th>Started</th>
                <th>Version</th>
                <th>Ended</th>
                <th className="r">Cost</th>
              </tr>
            </thead>
            <tbody>
              {j.latest.map((r, i) => (
                <tr key={i}>
                  <td>{r.started}</td>
                  <td>{r.version}</td>
                  <td>{r.ended}</td>
                  <td className={r.cost === 'no price' ? 'r mj-js' : 'r'}>{r.cost}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      ) : null}
    </div>
  );
}
