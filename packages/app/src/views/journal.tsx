/**
 * A space's Journal tab (VAN-3083): one day at a time, read as a document.
 * The day's date leads, then the month as a ribbon of how much each day
 * holds and the day's writes on a clock; beside the text, the day's
 * subjects and its history. A person edits a day by hand against the
 * revision they read, reads or compares an old version, and rolls back to
 * one; a rollback is a new version. Every write goes through the journal
 * routes under /api/v1.
 */
import { PopButton } from '../kit/controls.tsx';
import { useRef, useState, type FormEvent, type ReactNode } from 'react';
import type { ViewOf } from '../../../hub/src/web/views.ts';
import type { JournalModel } from '../../../hub/src/web/journal-page.ts';
import { clockText, journalHref, longDay, shiftDay, shortWeekday, writersOf, longMonth } from '../../../hub/src/web/journal-days.ts';
import { Icon } from '../kit/icon.tsx';
import { PageHeader } from '../kit/marks.tsx';
import { SmallAsks } from '../kit/small-ask.tsx';
import { send } from '../lib/api.ts';
import { useActs } from '../lib/acts.tsx';
import { useFrame } from '../lib/frame.ts';
import { SpaceAbove } from './space-head.tsx';
import { DayPulse, MonthRibbon } from './journal-pulse.tsx';
import { DeliveredInDay } from './journal-delivered.tsx';
import { NotesInDay, NotesSwitch } from './journal-notes.tsx';
import { JournalSide, Rollback, journalApi, useWrite } from './journal-side.tsx';

type Journal = ViewOf<'journal'>;

/** Words a person reads in a minute, for the day's reading time. */
const READ_PACE = 240;

const Text = ({ html }: { readonly html: string }) => <div className="rec-body jr-text" dangerouslySetInnerHTML={{ __html: html }} />;

function Restricted({ html, area, day }: { readonly html: string; readonly area: string; readonly day: string }) {
  return (
    <section className="jr-area" aria-label="Restricted">
      <p className="jr-area-tag">
        <Icon name="lock" size={14} />
        Restricted
      </p>
      <Text html={html} />
      <p className="jr-meta">
        Only you see this. It is kept in{' '}
        <a className="link" href={journalHref(area, { day })}>
          your restricted area
        </a>
        , and nothing in it leaves you.
      </p>
    </section>
  );
}

function Editor({ v }: { readonly v: JournalModel }) {
  const { refresh } = useActs();
  const write = useWrite();
  const [busy, setBusy] = useState(false);
  const field = useRef<HTMLTextAreaElement>(null);
  const save = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const text = (e.currentTarget.elements.namedItem('text') as HTMLTextAreaElement).value;
    setBusy(true);
    void write(async () => {
      await send('PUT', journalApi(v), { text, revision: v.revision });
      await refresh();
    }).finally(() => setBusy(false));
  };
  return (
    <details className="jr-edit" id="jr-edit" open={!v.last}>
      <summary className="btn sm">
        <Icon name="code" size={14} />
        Edit by hand
      </summary>
      <form onSubmit={save}>
        <label className="sr-only" htmlFor="jr-text">
          The page for {longDay(v.day)}
        </label>
        <textarea key={v.revision} ref={field} className="field" id="jr-text" name="text" rows={18} spellCheck defaultValue={v.text} />
        {v.asks ? <SmallAsks field={field} about={`Journal, ${longDay(v.day)}`} /> : null}
        <div className="jr-edit-acts">
          <button type="submit" className="btn primary" disabled={busy}>
            Save
          </button>
          <span className="jr-hint">Every save is a version you can roll back.</span>
        </div>
      </form>
    </details>
  );
}

function DayBody({ v, h24 }: { readonly v: JournalModel; readonly h24: boolean }) {
  const b = v.body;
  const back = journalHref(v.slug, { day: v.day });
  if (b.kind === 'compare')
    return (
      <>
        <div className="jr-note">
          Comparing the version of {b.at.when}, {b.at.who}, with the day as it stands.{' '}
          <a className="link" href={back}>
            Close
          </a>
        </div>
        <pre className="jr-diff">{b.diff}</pre>
      </>
    );
  if (b.kind === 'read')
    return (
      <>
        <div className="jr-note">
          The version of {b.at.when}, {b.at.who}.{' '}
          <a className="link" href={back}>
            Back to the day
          </a>
          {v.writable ? (
            <>
              {' '}
              <Rollback v={v} id={b.at.id} label="Roll back to this" />
            </>
          ) : null}
        </div>
        <Text html={b.html} />
      </>
    );
  return (
    <>
      {b.parts.length ? b.parts.map((x, i) => (x.restricted && b.area ? <Restricted key={i} html={x.html} area={b.area} day={v.day} /> : <Text key={i} html={x.html} />)) : <p className="none-here">Nothing written on this day{v.writable && v.day >= v.today ? ' yet' : ''}.</p>}
      {b.rest && b.area ? <Restricted html={b.rest} area={b.area} day={v.day} /> : null}
      <DeliveredInDay v={v} h24={h24} />
      <NotesInDay v={v} />
      <div className="jr-end">
        {v.last ? (
          <p className="jr-meta">
            Last written {clockText(v.last.minute, h24)}
            {v.last.on === v.day ? '' : ` ${shortWeekday(v.last.on)}`}, {v.last.who}. Revision <code>{v.revision}</code>.
          </p>
        ) : null}
        {v.writable ? <Editor v={v} /> : null}
      </div>
    </>
  );
}

/** The day in one line: its subjects, its words, and when it was written. */
function facts(v: JournalModel, h24: boolean): ReactNode[] {
  if (v.body.kind !== 'day' || !v.words) return [];
  const first = v.versions[v.versions.length - 1];
  const last = v.versions[0];
  const out: ReactNode[] = [
    <span>
      <b>{v.subjects.length}</b> subject{v.subjects.length === 1 ? '' : 's'}
    </span>,
    ...(v.delivered.length
      ? [
          <span>
            <b>{v.delivered.length}</b> delivered
          </span>,
        ]
      : []),
    <span>
      <b>{v.words.toLocaleString('en-US')}</b> words, about {Math.max(1, Math.round(v.words / READ_PACE))} min to read
    </span>,
  ];
  if (first && last)
    out.push(
      last.on === v.day ? (
        <span>
          Written <b>{clockText(first.minute, h24)}</b>
          {first.minute !== last.minute ? (
            <>
              {' '}to <b>{clockText(last.minute, h24)}</b>
            </>
          ) : null}
          , in {v.versions.length} version{v.versions.length === 1 ? '' : 's'}
        </span>
      ) : (
        <span>
          Written from <b>{clockText(first.minute, h24)}</b> in {v.versions.length} versions, last touched {shortWeekday(last.on)} {clockText(last.minute, h24)}
        </span>
      ),
    );
  return out;
}

function openEditor() {
  const box = document.getElementById('jr-edit');
  if (!(box instanceof HTMLDetailsElement)) return;
  box.open = true;
  box.scrollIntoView({ block: 'start' });
  document.getElementById('jr-text')?.focus();
}

export function JournalView({ view: v }: { readonly view: Journal }) {
  const h24 = useFrame().shell.prefs['dates.clock'] === '24';
  const writers = writersOf(v.versions);
  const [weekdayAndDate, year] = [longDay(v.day).replace(/, \d{4}$/, ''), v.day.slice(0, 4)];
  return (
    <>
      <SpaceAbove h={v.head} />
      <section className="jr" aria-labelledby="t-head">
        <PageHeader
          tile={{ form: 'icon', icon: 'pen' }}
          titleId="t-head"
          bar={`${shortWeekday(v.day)}, ${weekdayAndDate.replace(/^\w+, /, '')} ${year}`}
          title={
            <>
              {weekdayAndDate} <span className="jr-year">{year}</span>
            </>
          }
          sub={facts(v, h24)}
          actions={
            <>
              <NotesSwitch v={v} />
              <a className="btn sm icon" href={journalHref(v.slug, { day: shiftDay(v.day, -1) })} aria-label="The day before">
                <Icon name="left" size={14} />
              </a>
              <a className="btn sm icon" href={journalHref(v.slug, { day: shiftDay(v.day, 1) })} aria-label="The day after">
                <Icon name="right" size={14} />
              </a>
              {v.day === v.today ? (
                <span className="pill">Today</span>
              ) : (
                <a className="btn sm" href={journalHref(v.slug)}>
                  Today
                </a>
              )}
              <span className="jr-pick">
                <PopButton label={longMonth(v.month).split(' ')[0] ?? ''}>
                  <MonthRibbon v={v} />
                </PopButton>
              </span>
              {v.writable && v.body.kind === 'day' ? (
                <button type="button" className="btn sm" onClick={openEditor}>
                  <Icon name="pen" size={13} />
                  Edit
                </button>
              ) : null}
            </>
          }
        />
        <div className="jr-body">
          <JournalSide v={v} writers={writers} h24={h24} />
          <article className="jr-day">
            <DayBody v={v} h24={h24} />
          </article>
        </div>
        <DayPulse v={v} writers={writers} h24={h24} />
      </section>
    </>
  );
}
