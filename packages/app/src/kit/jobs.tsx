/**
 * One job as a row (VAN-3112): what it is, its last run, its picks, how it
 * acts, its meter, and its switch and Run now. Your jobs, a space's Jobs,
 * and the admin's Jobs draw jobs with these, through the jobs API. A live
 * template installed in a space draws as a smaller row with the same
 * switch (ORC-0067): it gives Sprout tools and runs nothing.
 */
import { WriteError } from './controls.tsx';
import { useState, type CSSProperties, type FormEvent, type ReactNode } from 'react';
import type { JobMeter, JobPills, JobRow, JobStop, ToolRow } from '../../../hub/src/web/job-card.ts';
import { send } from '../lib/api.ts';
import { useActs } from '../lib/acts.tsx';
import { useWrite } from '../lib/write.ts';
import { Switch } from './controls.tsx';
import { Time } from './time.tsx';
import { AdminAct } from './admin.tsx';

const install = (id: string): string => `/api/v1/installs/${encodeURIComponent(id)}`;
const words = (e: unknown, or: string): string => (e instanceof Error && e.message ? e.message : or);
/** The person an admin acts for, as each act's body names them. */
const forWhom = (r: { readonly person?: string }): { readonly person?: string } => (r.person ? { person: r.person } : {});

/** The meter beside a switch: spent against its budget or this month, then what its runs did. */
export function Meter({ m }: { readonly m: JobMeter }) {
  return (
    <div className="st-td" data-l={m.label}>
      <span className="st-jmeter">
        <span className="st-jsum">
          <span className={`st-num${m.over ? ' st-over' : ''}`}>{m.spent}</span>
          <span className="st-meter" aria-hidden="true">
            <i style={{ width: `${m.pct}%` }} />
          </span>
        </span>
        {m.lines.map((l, i) => (
          <small key={i}>{l}</small>
        ))}
      </span>
    </div>
  );
}

function LastRunLine({ r }: { readonly r: JobRow }) {
  const l = r.last;
  if (!l) return <small>It has not run yet.</small>;
  const when = <Time at={l.at}>{l.when}</Time>;
  return (
    <small className="st-jlast">
      Last run {l.href ? <a href={l.href}>{when}</a> : when}, {l.how}
      {l.made.length ? (
        <>
          ; made{' '}
          {l.made.map((m, i) => (
            <span key={m.key}>
              {i ? ', ' : ''}
              <a href={m.href}>{m.key}</a>
            </span>
          ))}
          {l.more ? ` and ${l.more} more` : ''}
        </>
      ) : null}
      .
    </small>
  );
}

/** A setting's pills: any mix of its choices, at least one, saved as they change. */
function Pills({ r, p }: { readonly r: JobRow; readonly p: JobPills }) {
  const { say } = useActs();
  const [picked, setPicked] = useState(() => p.choices.filter((c) => c.on).map((c) => c.name));
  const flip = (name: string): void => {
    const on = !picked.includes(name);
    if (!on && picked.length < 2) return say('Keep at least one.');
    const next = on ? [...picked, name] : picked.filter((x) => x !== name);
    const was = picked;
    setPicked(next);
    send('PUT', `${install(r.id)}/values`, { values: { [p.name]: next }, ...forWhom(r) }).catch((e: unknown) => {
      setPicked(was);
      say(words(e, 'That did not change.'));
    });
  };
  return (
    <div className="st-jp">
      <span>{p.name}</span>
      <div className="whoseg" role="group" aria-label={`${r.template}: ${p.name}`}>
        {p.choices.map((c) => (
          <button key={c.name} type="button" aria-pressed={picked.includes(c.name)} onClick={() => flip(c.name)}>
            {c.name}
            {c.at ? (
              <>
                {' '}
                <small>{c.at}</small>
              </>
            ) : null}
          </button>
        ))}
      </div>
    </div>
  );
}

/** How a job acts, as its space's owner or an admin changes it. */
function HowItActs({ r }: { readonly r: JobRow }) {
  const w = useWrite();
  const s = r.settings!;
  const { say } = useActs();
  const submit = (e: FormEvent<HTMLFormElement>): void => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const text = (k: string): string => String(f.get(k) ?? '');
    void w.run('PATCH', install(r.id), { acts: text('acts'), model: text('model') || null, budget: text('budget') === '' ? null : { amount: Number(text('budget')), per: text('per') || '30d' }, guidance: text('guidance'), ...(s.outside ? { outside: text('outside') } : {}) }).then((ok) => ok || say('That did not save.'));
  };
  return (
    <details className="st-jm">
      <summary>How it acts</summary>
      <form className="st-jf" onSubmit={submit}>
        {s.shared ? <small>{s.shared}</small> : null}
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
            <option value="">The template's own</option>
            {s.models.map((m) => (
              <option key={m} value={m}>
                {m}
              </option>
            ))}
          </select>
        </label>
        <label>
          <span>Budget, USD</span>
          <input className="field" type="number" min={0} step={1} name="budget" defaultValue={s.budget ?? ''} placeholder="No budget of its own" />
        </label>
        <label>
          <span>Per</span>
          <input className="field" name="per" defaultValue={s.per} pattern="[1-9][0-9]{0,3}[dh]" title="Whole days or hours, such as 7d or 36h" />
        </label>
        {s.outside ? (
          <label>
            <span>Requests from outside the team</span>
            <select className="field" name="outside" defaultValue={s.outside}>
              <option value="strict">Checked strictly</option>
              <option value="open">Checked by the usual questions</option>
            </select>
          </label>
        ) : null}
        <label>
          <span>Guidance</span>
          <textarea className="field" name="guidance" rows={3} maxLength={4000} defaultValue={s.guidance} />
        </label>
        <button className="btn sm primary" type="submit" disabled={w.busy}>
          Save
        </button>
        <WriteError text={w.error ?? null} />
      </form>
    </details>
  );
}

function Acts({ r }: { readonly r: Pick<JobRow, 'id' | 'toggle' | 'state' | 'person'> & { readonly runs?: boolean } }) {
  const { say, refresh } = useActs();
  const [busy, setBusy] = useState(false);
  if (!r.toggle) return <span className="st-num">{r.state}</span>;
  const flip = (on: boolean): void => {
    setBusy(true);
    send('POST', `${install(r.id)}/switch`, { on, ...forWhom(r) })
      .then(refresh)
      .catch((e: unknown) => say(words(e, 'That did not change.')))
      .finally(() => setBusy(false));
  };
  const run = (): void => {
    setBusy(true);
    send<{ held?: string }>('POST', `${install(r.id)}/run`, forWhom(r))
      .then((j) => say(j.held ? `Held back: ${j.held}` : r.person ? `Started for ${r.person}. Its work shows in their Inbox when it is done.` : 'Started. Its work shows in your Inbox when it is done.'))
      .catch((e: unknown) => say(words(e, 'That did not start.')))
      .finally(() => setBusy(false));
  };
  return (
    <>
      {r.runs ? (
        <button type="button" className="btn sm" aria-label={`Run ${r.toggle.label} now`} disabled={busy} onClick={run}>
          Run now
        </button>
      ) : null}
      <Switch on={r.toggle.on} label={r.toggle.label} disabled={busy} onFlip={flip} />
    </>
  );
}

export function JobRowView({ r }: { readonly r: JobRow }) {
  return (
    <div className="st-tr">
      <div className="st-td">
        <span className="st-who">
          <b>{r.template}</b>
          {r.lines.map((l, i) => (
            <small key={i}>{l}</small>
          ))}
          <LastRunLine r={r} />
          {r.pills.map((p) => (
            <Pills key={p.name} r={r} p={p} />
          ))}
          {r.settings ? <HowItActs r={r} /> : null}
        </span>
      </div>
      <Meter m={r.meter} />
      <div className="st-td end">
        <Acts r={r} />
        {r.remove ? <AdminAct label="Remove" method="DELETE" url={r.remove.url} tone="danger" confirm={r.remove.confirm} /> : null}
      </div>
    </div>
  );
}

/** A table of job rows. */
export function JobTable({ rows }: { readonly rows: readonly JobRow[] }) {
  return (
    <div className="st-tbl" style={{ '--cols': 'minmax(0,1.6fr) minmax(0,1fr) auto' } as CSSProperties}>
      {rows.map((r) => (
        <JobRowView key={r.id} r={r} />
      ))}
    </div>
  );
}

/** A table of live templates installed in spaces: each one's switch, or its state for a reader who holds none, and what else the page lets them do with it. */
export function ToolTable({ rows, more }: { readonly rows: readonly ToolRow[]; readonly more?: (r: ToolRow) => ReactNode }) {
  return (
    <div className="st-tbl" style={{ '--cols': `minmax(0,1fr) ${more ? 200 : 120}px` } as CSSProperties}>
      {rows.map((r) => (
        <div key={r.id} className="st-tr">
          <div className="st-td">
            <span className="st-who">
              <b>{r.template}</b>
              {r.lines.map((l, i) => (
                <small key={i}>{l}</small>
              ))}
            </span>
          </div>
          <div className="st-td end">
            {more?.(r)}
            <Acts r={r} />
          </div>
        </div>
      ))}
    </div>
  );
}

/** Stops every job in a space at once, without touching each switch, or lets them run again. */
export function StopRow({ s }: { readonly s: JobStop }) {
  const w = useWrite();
  return (
    <div className="st-row">
      <div className="st-lab">
        <b>{s.name}</b>
        <small>{s.stopped ? 'Every job here is stopped. Nothing fires until you let them run.' : 'Stops every job here at once, without touching each switch.'}</small>
      </div>
      <div className="st-ctl">
        <button className={`btn sm${s.stopped ? ' primary' : ''}`} type="button" disabled={w.busy} onClick={() => void w.run('PUT', `/api/v1/workspaces/${encodeURIComponent(s.slug)}/jobs`, { stopped: !s.stopped })}>
          {s.stopped ? 'Let jobs run again' : 'Stop every job'}
        </button>
        <WriteError text={w.error ?? null} />
      </div>
    </div>
  );
}
