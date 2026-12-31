/**
 * The timesheet (VAN-3095): a week as the time system reads it, one row per
 * charge line with the items and categories under it as rows a person
 * edits, or a month's days, lines, and programs. Every change posts to the
 * log the text verbs use, then the page reads again so every total is the
 * hub's.
 */
import type { ViewOf } from '../../../hub/src/web/views.ts';
import type { TimeCell, TimeEntry, TimeLine, TimeModel } from '../../../hub/src/web/time-model.ts';
import { MenuButton, Segmented, WriteError } from '../kit/controls.tsx';
import { KeyChip, PageHeader } from '../kit/marks.tsx';
import { useActs } from '../lib/acts.tsx';
import { useWrite, type Write } from '../lib/write.ts';
import { AddTime, ByProgram, hoursOf, logTime, MonthBody, round, StatusBox, Suggestions } from './time-boxes.tsx';

function Cell({ m, e, c, day, w }: { readonly m: TimeModel; readonly e: TimeEntry; readonly c: TimeCell; readonly day: TimeModel['days'][number]; readonly w: Write }) {
  const cls = `n${day.short ? ' short' : ''}`;
  if (!m.open)
    return (
      <td className={cls}>
        <span {...(c.note ? { title: c.note } : {})}>{c.hours}</span>
      </td>
    );
  const commit = (el: HTMLInputElement): void => {
    if (el.value === c.hours) return;
    const v = hoursOf(el.value);
    if (Number.isNaN(v)) return w.fail('Hours are a number, such as 7.5 or 7:30.');
    const who = e.item ? { item: e.item, ...(c.line ? { line: c.line } : {}) } : { category: e.category!, ...(e.program ? { program: e.program } : {}) };
    void logTime(w, [{ day: day.day, hours: round(v), ...who }]);
  };
  return (
    <td className={cls}>
      <input
        className="ts-in"
        inputMode="decimal"
        aria-label={`${e.item ?? e.category} on ${day.long}`}
        defaultValue={c.hours}
        key={c.hours}
        disabled={w.busy}
        {...(c.note ? { title: c.note } : {})}
        onBlur={(ev) => commit(ev.currentTarget)}
        onKeyDown={(ev) => ev.key === 'Enter' && commit(ev.currentTarget)}
      />
    </td>
  );
}

function EntryRow({ m, e, w }: { readonly m: TimeModel; readonly e: TimeEntry; readonly w: Write }) {
  return (
    <tr className="ts-entry">
      <td className="ts-name">
        {e.item ? (
          <>
            <KeyChip k={e.item} /> <span className="ts-t">{e.title}</span>
          </>
        ) : (
          <span className="ts-t">
            {e.label}
            {e.program ? (
              <>
                {' '}
                <em>on {e.program}</em>
              </>
            ) : null}
          </span>
        )}
      </td>
      {e.cells.map((c, i) => (
        <Cell key={m.days[i]!.day} m={m} e={e} c={c} day={m.days[i]!} w={w} />
      ))}
      <td className="n">{e.total}</td>
      <td className="n ts-plan" />
    </tr>
  );
}

function LineRows({ m, l, w }: { readonly m: TimeModel; readonly l: TimeLine; readonly w: Write }) {
  return (
    <>
      <tr className="ts-line">
        <td className="ts-p">
          <b>{l.name}</b>
          {l.pick ? (
            <span className="ts-pick" title={`More than one line fits: ${l.pick.join(', ')}`}>
              pick a line
            </span>
          ) : null}
          {l.task ? <span className="ts-task">{l.task}</span> : null}
          {l.ids ? <span className="ts-ids">{l.ids}</span> : null}
        </td>
        {l.hours.map((x, i) => (
          <td key={m.days[i]!.day} className={`n${m.days[i]!.short ? ' short' : ''}`}>
            {x}
            {l.planned[i] ? <small>of {l.planned[i]}</small> : null}
          </td>
        ))}
        <td className="n">
          <b>{l.total}</b>
        </td>
        <td className="n ts-plan">{l.plannedTotal}</td>
      </tr>
      {l.entries.map((e) => (
        <EntryRow key={e.item ?? `${e.category}/${e.program ?? ''}`} m={m} e={e} w={w} />
      ))}
    </>
  );
}

function WeekGrid({ m, w }: { readonly m: TimeModel; readonly w: Write }) {
  const short = (i: number): string => (m.days[i]!.short ? ' short' : '');
  return (
    <section className="runs-box ts-box">
      <div className="ts-scroll">
        <table className="ts-grid">
          <thead>
            <tr>
              <th>Charge line</th>
              {m.days.map((d, i) => (
                <th key={d.day} className={`n${short(i)}${d.today ? ' today' : ''}`}>
                  <span>{d.weekday}</span>
                  <b>{d.date}</b>
                </th>
              ))}
              <th className="n">Total</th>
              <th className="n">Planned</th>
            </tr>
          </thead>
          <tbody>
            {m.lines.length ? (
              m.lines.map((l, i) => <LineRows key={i} m={m} l={l} w={w} />)
            ) : (
              <tr>
                <td colSpan={m.days.length + 3} className="ts-none">
                  Nothing logged this week.{m.open ? ' Add a row below, or confirm what Vantage suggests.' : ''}
                </td>
              </tr>
            )}
          </tbody>
          <tfoot>
            <tr className="ts-sum">
              <td>Logged</td>
              {m.days.map((d, i) => (
                <td key={d.day} className={`n${short(i)}`}>
                  {d.logged}
                  {d.short ? <small>short</small> : null}
                </td>
              ))}
              <td className="n">
                <b>{m.total}</b>
              </td>
              <td className="n ts-plan">{m.plannedTotal}</td>
            </tr>
            <tr className="ts-exp">
              <td>Expected</td>
              {m.days.map((d) => (
                <td key={d.day} className="n">
                  {d.expected}
                </td>
              ))}
              <td className="n">{m.expectedTotal}</td>
              <td />
            </tr>
          </tfoot>
        </table>
      </div>
    </section>
  );
}

export function TimeView({ view: m }: { readonly view: ViewOf<'time'> }) {
  const w = useWrite();
  const { refresh } = useActs();
  const copy = (from: string): void =>
    void w.run<{ logged?: readonly unknown[] }>('POST', '/api/v1/time/copy', { from, to: m.week }, async (r) => {
      if (r.logged && !r.logged.length) w.fail('Nothing to copy: every line of that week is already filled here.');
      else await refresh();
    });
  const actions = (
    <>
      <span className="ts-nav">
        <a className="btn" href={m.nav.earlier} aria-label="Earlier">
          ‹
        </a>
        <a className="btn" href={m.nav.now}>
          {m.nav.nowLabel}
        </a>
        <a className="btn" href={m.nav.later} aria-label="Later">
          ›
        </a>
      </span>
      <Segmented
        label="View"
        options={[
          { label: 'Week', href: m.nav.week, pressed: m.week !== undefined },
          { label: 'Month', href: m.nav.month, pressed: m.week === undefined },
        ]}
      />
      {m.copy.length ? <MenuButton label="Copy from week" align="right" items={m.copy} onPick={copy} /> : null}
    </>
  );
  const sub = [m.person, m.period, `${m.total} of ${m.expectedTotal} h`, m.shortDays ? <span className="ts-short">{`${m.shortDays} short day${m.shortDays === 1 ? '' : 's'}`}</span> : null, <code>{m.address}</code>];
  return (
    <div className="ts">
      <PageHeader tile={{ form: 'icon', icon: 'clock' }} title="Timesheet" long sub={sub} actions={actions} />
      {m.week !== undefined ? (
        <>
          {m.status ? <StatusBox m={m} s={m.status} w={w} /> : null}
          <WeekGrid m={m} w={w} />
          {m.suggestions.length ? <Suggestions m={m} w={w} /> : null}
          {m.add ? <AddTime add={m.add} days={m.days} w={w} /> : null}
          {m.programs.length ? <ByProgram programs={m.programs} /> : null}
        </>
      ) : (
        <MonthBody m={m} />
      )}
      <WriteError text={w.error} />
    </div>
  );
}
