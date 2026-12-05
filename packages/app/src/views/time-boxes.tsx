/**
 * The boxes around a timesheet's grid: where the week's submission stands
 * (VAN-3096), what Vantage suggests from what the person held, adding
 * time, hours by program, and a month's calendar and lines.
 */
import { useState, type FormEvent } from 'react';
import type { TimeModel, TimeStatus } from '../../../hub/src/web/time-model.ts';
import { MenuButton } from '../kit/controls.tsx';
import { KeyChip } from '../kit/marks.tsx';
import type { Write } from '../lib/write.ts';
import { Time } from '../kit/time.tsx';

/** Hours as a person types them: 7.5, 7,5, or 7:30. NaN when it is none of those. */
export function hoursOf(text: string): number {
  const v = text.trim().replace(',', '.');
  if (!v) return 0;
  if (v.indexOf(':') > 0) {
    const [a, b] = v.split(':');
    return Number(a) + Number(b) / 60;
  }
  return Number(v);
}

export const round = (n: number): number => Math.round(n * 100) / 100;

/** One log entry as the time API takes it. */
export interface Entry {
  readonly day: string;
  readonly hours: number;
  readonly item?: string;
  readonly category?: string;
  readonly program?: string;
  readonly line?: string;
  readonly note?: string;
}

export const logTime = (w: Write, entries: readonly Entry[]): Promise<boolean> => w.run('POST', '/api/v1/time/entries', { entries });

/** Where the week's submission stands, every state it went through, and the act that submits it. */
export function StatusBox({ m, s, w }: { readonly m: TimeModel; readonly s: TimeStatus; readonly w: Write }) {
  return (
    <section className={`runs-box ts-status st-${s.state}`}>
      <div className="ts-bh">
        <div className="ts-st">
          <b>{s.words}</b>
          {s.reason ? <span className="ts-reason">{s.reason}</span> : null}
          {s.ref ? <span className="ts-ref">{s.ref}</span> : null}
        </div>
        {s.act ? (
          <button type="button" className="btn primary" disabled={w.busy} onClick={() => void w.run('POST', '/api/v1/time/submit', { day: m.week })}>
            {s.act}
          </button>
        ) : null}
      </div>
      {s.history.length ? (
        <ol className="ts-hist">
          {s.history.map((x, i) => (
            <li key={i} className={`st-${x.status}`}>
              <Time at={x.at}>{x.clock}</Time> {x.status}
              {x.reason ? `: ${x.reason}` : ''}
            </li>
          ))}
        </ol>
      ) : null}
    </section>
  );
}

/** What the person held, as hours to confirm; nothing counts until they do. */
export function Suggestions({ m, w }: { readonly m: TimeModel; readonly w: Write }) {
  const [hours, setHours] = useState<Readonly<Record<string, string>>>({});
  const id = (s: TimeModel['suggestions'][number]): string => `${s.day}/${s.item}`;
  const entryOf = (s: TimeModel['suggestions'][number]): Entry[] => {
    const v = hoursOf(hours[id(s)] ?? s.hours);
    return v > 0 ? [{ day: s.day, item: s.item, hours: round(v) }] : [];
  };
  const confirm = (entries: readonly Entry[]): void => void (entries.length && logTime(w, entries));
  return (
    <section className="runs-box">
      <div className="ts-bh">
        <h2>Suggested from what you held</h2>
        <button type="button" className="btn primary" disabled={w.busy} onClick={() => confirm(m.suggestions.flatMap(entryOf))}>
          Confirm all
        </button>
      </div>
      <p className="runs-note">Nothing counts until you confirm it. Change the hours first if they are wrong.</p>
      <ul className="ts-sug">
        {m.suggestions.map((s) => (
          <li key={id(s)}>
            <span className="ts-sd">{s.long}</span>
            <KeyChip k={s.item} />
            <span className="ts-t">{s.title}</span>
            <span className="ts-why">{s.why}</span>
            <input className="ts-in" inputMode="decimal" aria-label={`Hours for ${s.item} on ${s.long}`} value={hours[id(s)] ?? s.hours} onChange={(e) => setHours({ ...hours, [id(s)]: e.target.value })} />
            <button type="button" className="btn" disabled={w.busy} onClick={() => confirm(entryOf(s))}>
              Confirm
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Adds time to a day: on an item by its key, or on a category with an optional program. */
export function AddTime({ add, days, w }: { readonly add: NonNullable<TimeModel['add']>; readonly days: TimeModel['days']; readonly w: Write }) {
  const [day, setDay] = useState(add.day);
  const [what, setWhat] = useState('');
  const submit = (e: FormEvent<HTMLFormElement>): void => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const text = (k: string): string => String(f.get(k) ?? '').trim();
    const v = hoursOf(text('hours'));
    if (!(v > 0)) return w.fail('Hours are a number above 0, such as 7.5 or 7:30.');
    const who = what ? { category: what, ...(text('program') ? { program: text('program') } : {}) } : { item: text('item') };
    void logTime(w, [{ day, hours: round(v), ...who, ...(text('note') ? { note: text('note') } : {}) }]);
  };
  return (
    <section className="runs-box">
      <h2>Add time</h2>
      <form className="ts-add" onSubmit={submit}>
        <span>
          <MenuButton label="Day" items={days.map((d) => ({ label: d.long, value: d.day, checked: d.day === day }))} onPick={setDay} />
        </span>
        <span>
          <MenuButton label="An item" items={[{ label: 'An item', value: '', checked: what === '' }, ...add.categories.map((c) => ({ label: c.name, value: c.id, checked: what === c.id }))]} onPick={setWhat} />
        </span>
        {what ? <input className="field ts-prog" name="program" placeholder="Program (optional)" aria-label="Program" autoComplete="off" /> : <input className="field" name="item" placeholder="Item key, SW-12" aria-label="Item key" autoComplete="off" required />}
        <input className="field ts-h" name="hours" inputMode="decimal" placeholder="Hours" aria-label="Hours" required />
        <input className="field" name="note" placeholder="Note" aria-label="Note" autoComplete="off" />
        <button className="btn primary" type="submit" disabled={w.busy}>
          Add
        </button>
      </form>
    </section>
  );
}

export function ByProgram({ programs }: { readonly programs: TimeModel['programs'] }) {
  return (
    <section className="runs-box">
      <h2>By program</h2>
      {programs.length ? (
        programs.map((x) => (
          <div key={x.name} className="an-hb ts-pr">
            <span>{x.name}</span>
            <div className="t">
              <i style={{ width: `${x.share}%` }} />
            </div>
            <span>{x.hours} h</span>
          </div>
        ))
      ) : (
        <p className="runs-empty">None yet.</p>
      )}
    </section>
  );
}

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/** A month: hours each day on a calendar, then its charge lines and programs. */
export function MonthBody({ m }: { readonly m: TimeModel }) {
  return (
    <>
      <section className="runs-box">
        <div className="ts-cal" role="grid" aria-label="Hours each day">
          {WEEKDAYS.map((x) => (
            <div key={x} className="ts-cal-h">
              {x}
            </div>
          ))}
          {Array.from({ length: m.lead }, (_, i) => (
            <div key={`x${i}`} className="ts-cal-x" />
          ))}
          {m.days.map((d, i) => (
            <a key={d.day} className={`ts-cal-d${d.short ? ' short' : ''}${d.today ? ' today' : ''}`} href={m.hrefs[i]}>
              <span>{d.date}</span>
              <b>{d.logged}</b>
              {d.short ? <small>short</small> : null}
            </a>
          ))}
        </div>
      </section>
      <div className="an-grid">
        <section className="runs-box">
          <h2>By charge line</h2>
          {m.lines.length ? (
            <table className="run-items an-table">
              <thead>
                <tr>
                  <th>Line</th>
                  <th className="hide-s">Program</th>
                  <th className="n">Hours</th>
                  <th className="n">Planned</th>
                </tr>
              </thead>
              <tbody>
                {m.lines.map((l, i) => (
                  <tr key={i}>
                    <td>{l.name}</td>
                    <td className="hide-s">{l.program ?? ''}</td>
                    <td className="n">
                      <b>{l.total}</b>
                    </td>
                    <td className="n ts-plan">{l.plannedTotal}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <p className="runs-empty">Nothing logged this month.</p>
          )}
        </section>
        <ByProgram programs={m.programs} />
      </div>
    </>
  );
}
