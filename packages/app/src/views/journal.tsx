/**
 * A space's Journal tab (VAN-3083): one day at a time, moved by day, with
 * the month's calendar marking the days written. A person edits a day by
 * hand against the revision they read, reads or compares an old version,
 * and rolls back to one; a rollback is a new version. Every write goes
 * through the journal routes under /api/v1.
 */
import { PageHeader } from '../kit/marks.tsx';
import { useRef, useState, type FormEvent } from 'react';
import type { ViewOf } from '../../../hub/src/web/views.ts';
import type { JournalLine, JournalModel } from '../../../hub/src/web/journal-page.ts';
import { journalHref, longDay, longMonth, monthCells, shiftDay, shiftMonth } from '../../../hub/src/web/journal-days.ts';
import { Icon } from '../kit/icon.tsx';
import { SmallAsks } from '../kit/small-ask.tsx';
import { Refused, send } from '../lib/api.ts';
import { useActs } from '../lib/acts.tsx';
import { useFrame } from '../lib/frame.ts';
import { navigate } from '../lib/router.ts';
import { SpaceAbove } from './space-head.tsx';

type Journal = ViewOf<'journal'>;

const MOVED = 'This day changed since you opened it, and nothing was saved. Copy your text, then reload to see the day as it stands.';

const api = (v: JournalModel): string => `/api/v1/workspaces/${encodeURIComponent(v.slug)}/journal/${v.day}`;

/** Says what a write came to: a day that moved since is its own case. */
function useWrite(): (run: () => Promise<void>) => Promise<void> {
  const { say } = useActs();
  return async (run) => {
    try {
      await run();
    } catch (e) {
      say(e instanceof Refused ? (e.status === 409 ? MOVED : e.message) : 'Could not save. Try again.');
    }
  };
}

function Rollback({ v, id, label }: { readonly v: JournalModel; readonly id: string; readonly label: string }) {
  const write = useWrite();
  const [busy, setBusy] = useState(false);
  const roll = () => {
    setBusy(true);
    void write(async () => {
      const j = await send<{ day: string }>('POST', `${api(v)}/rollback`, { version: id, revision: v.revision });
      navigate(journalHref(v.slug, { day: j.day }));
    }).finally(() => setBusy(false));
  };
  return (
    <button type="button" className="btn sm" disabled={busy} onClick={roll}>
      {label}
    </button>
  );
}

const Who = ({ x }: { readonly x: JournalLine }) => (
  <>
    {x.who}
    {x.rollback ? ' · rollback' : ''}
  </>
);

function Calendar({ v }: { readonly v: JournalModel }) {
  const sunday = useFrame().shell.prefs['week.start'] === 'sunday';
  const { heads, cells } = monthCells(v.month, sunday);
  const written = new Set(v.written);
  const title = longMonth(v.month);
  return (
    <nav className="jr-cal" aria-label={`Days of ${title}`}>
      <div className="jr-cal-head">
        <a className="btn sm icon ghost" href={journalHref(v.slug, { day: v.day, month: shiftMonth(v.month, -1) })} aria-label="Month before">
          <Icon name="left" size={14} />
        </a>
        <b>{title}</b>
        <a className="btn sm icon ghost" href={journalHref(v.slug, { day: v.day, month: shiftMonth(v.month, 1) })} aria-label="Month after">
          <Icon name="right" size={14} />
        </a>
      </div>
      <div className="jr-cal-grid">
        {heads.map((h) => (
          <span key={h} aria-hidden="true">
            {h}
          </span>
        ))}
        {cells.map((day, i) =>
          day ? (
            <a key={day} href={journalHref(v.slug, { day })} className={[written.has(day) ? 'on' : '', day === v.today ? 'today' : ''].filter(Boolean).join(' ') || undefined} aria-label={`${longDay(day)}${written.has(day) ? ', written' : ''}`} {...(day === v.day ? { 'aria-current': 'date' as const } : {})}>
              {Number(day.slice(8))}
            </a>
          ) : (
            <span key={`lead-${i}`} />
          ),
        )}
      </div>
      <p className="jr-cal-key">
        {v.written.length} day{v.written.length === 1 ? '' : 's'} written this month
      </p>
    </nav>
  );
}

function Versions({ v }: { readonly v: JournalModel }) {
  if (!v.versions.length) return <p className="none-here">No versions yet.</p>;
  return (
    <ol className="jr-versions">
      {v.versions.map((x, i) => (
        <li key={x.id}>
          <span className="jr-v-when">{x.when}</span>
          <span className="jr-v-who">
            <Who x={x} />
          </span>
          <span className="jr-v-acts">
            {i === 0 ? (
              <span className="pill">Current</span>
            ) : (
              <>
                <a className="link" href={journalHref(v.slug, { day: v.day, v: x.id })}>
                  Read
                </a>{' '}
                <a className="link" href={journalHref(v.slug, { day: v.day, cmp: x.id })}>
                  Compare
                </a>
                {v.writable ? (
                  <>
                    {' '}
                    <Rollback v={v} id={x.id} label="Roll back" />
                  </>
                ) : null}
              </>
            )}
          </span>
        </li>
      ))}
    </ol>
  );
}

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
      await send('PUT', api(v), { text, revision: v.revision });
      await refresh();
    }).finally(() => setBusy(false));
  };
  return (
    <details className="jr-edit" open={!v.last}>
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

function DayBody({ v }: { readonly v: JournalModel }) {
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
      {b.parts.length ? b.parts.map((x, i) => (x.restricted && b.area ? <Restricted key={i} html={x.html} area={b.area} day={v.day} /> : <Text key={i} html={x.html} />)) : <p className="none-here">Nothing written on this day{v.writable ? ' yet' : ''}.</p>}
      {v.last ? (
        <p className="jr-meta">
          Last written {v.last.when}, {v.last.who}. Revision <code>{v.revision}</code>.
        </p>
      ) : null}
      {b.rest && b.area ? <Restricted html={b.rest} area={b.area} day={v.day} /> : null}
      {v.writable ? <Editor v={v} /> : null}
    </>
  );
}

export function JournalView({ view: v }: { readonly view: Journal }) {
  return (
    <>
      <SpaceAbove h={v.head} />
      <PageHeader tile={{ form: 'icon', icon: 'pen' }} title="Journal" />
      <section className="jr" aria-labelledby="t-head">
        <div className="jr-nav">
          <a className="btn sm icon" href={journalHref(v.slug, { day: shiftDay(v.day, -1) })} aria-label="The day before">
            <Icon name="left" size={14} />
          </a>
          <h2 id="t-head">{longDay(v.day)}</h2>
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
        </div>
        <div className="jr-body">
          <article className="jr-day">
            <DayBody v={v} />
          </article>
          <aside className="jr-side">
            <Calendar v={v} />
            <section aria-labelledby="jr-vh">
              <h3 className="sub-head" id="jr-vh">
                Versions of this day
              </h3>
              <Versions v={v} />
            </section>
          </aside>
        </div>
      </section>
    </>
  );
}
