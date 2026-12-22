/**
 * The Journal's side column (VAN-3083): the day's subjects, the one in view
 * marked as the reader scrolls, each a jump to its heading; and the day's
 * history, its versions gathered into sittings by writer, each with Read,
 * Compare, and Roll back. A rollback is a new version. On a phone the two
 * fold into one card that opens on a tab.
 */
import { useEffect, useState, type ReactElement } from 'react';
import type { JournalLine, JournalModel } from '../../../hub/src/web/journal-page.ts';
import { clockText, journalHref, longDay, sittings, type Sitting } from '../../../hub/src/web/journal-days.ts';
import { Refused, send } from '../lib/api.ts';
import { useActs } from '../lib/acts.tsx';
import { navigate } from '../lib/router.ts';
import { writerColor } from './journal-pulse.tsx';
import { deliveryAnchor, deliveryGist } from './journal-delivered.tsx';

const MOVED = 'This day changed since you opened it, and nothing was saved. Copy your text, then reload to see the day as it stands.';

export const journalApi = (v: JournalModel): string => `/api/v1/workspaces/${encodeURIComponent(v.slug)}/journal/${v.day}`;

/** Says what a write came to: a day that moved since is its own case. */
export function useWrite(): (run: () => Promise<void>) => Promise<void> {
  const { say } = useActs();
  return async (run) => {
    try {
      await run();
    } catch (e) {
      say(e instanceof Refused ? (e.status === 409 ? MOVED : e.message) : 'Could not save. Try again.');
    }
  };
}

export function Rollback({ v, id, label, className = 'btn sm' }: { readonly v: JournalModel; readonly id: string; readonly label: string; readonly className?: string }) {
  const write = useWrite();
  const [busy, setBusy] = useState(false);
  const roll = () => {
    setBusy(true);
    void write(async () => {
      const j = await send<{ day: string }>('POST', `${journalApi(v)}/rollback`, { version: id, revision: v.revision });
      navigate(journalHref(v.slug, { day: j.day }));
    }).finally(() => setBusy(false));
  };
  return (
    <button type="button" className={className} disabled={busy} onClick={roll}>
      {label}
    </button>
  );
}

const anchorOf = (id: string): HTMLElement | null => document.querySelector(`.jr-day [data-anchor="${CSS.escape(id)}"]`);

/** The subject whose heading the reader last scrolled past. */
function useInView(ids: readonly string[]): string | undefined {
  const [seen, setSeen] = useState(ids[0]);
  useEffect(() => {
    const heads = ids.map(anchorOf).filter((x): x is HTMLElement => Boolean(x));
    if (!heads.length || typeof IntersectionObserver === 'undefined') return;
    const watch = new IntersectionObserver(
      () => {
        const passed = heads.filter((h) => h.getBoundingClientRect().top < window.innerHeight * 0.3);
        const last = passed[passed.length - 1] ?? heads[0];
        setSeen(last?.dataset['anchor']);
      },
      { rootMargin: '0px 0px -70% 0px', threshold: [0, 1] },
    );
    for (const h of heads) watch.observe(h);
    return () => watch.disconnect();
  }, [ids]);
  return seen;
}

/** The day in reading order: each subject, and each delivery before the subject it arrived ahead of. */
type Row = { readonly id: string; readonly text: string; readonly n?: number; readonly gist?: string };

function rowsOf(v: JournalModel, h24: boolean): Row[] {
  const known = new Set(v.subjects.map((s) => s.id));
  const delivered = (keep: (before: string | undefined) => boolean): Row[] => v.delivered.filter((d) => keep(d.before)).map((d) => ({ id: deliveryAnchor(d), text: d.title, gist: `${clockText(d.minute, h24)} · ${deliveryGist(d)}` }));
  const rows = v.subjects.flatMap((s, i): Row[] => [...delivered((b) => b === s.id), { id: s.id, text: s.text, n: i + 1 }]);
  return [...rows, ...delivered((b) => !b || !known.has(b))];
}

function Subjects({ v, h24 }: { readonly v: JournalModel; readonly h24: boolean }) {
  const rows = rowsOf(v, h24);
  const seen = useInView(rows.map((r) => r.id));
  if (!rows.length) return <p className="jr-none">{v.body.kind === 'compare' ? 'A comparison has no subjects.' : 'No subjects on this day.'}</p>;
  return (
    <ol className="jr-ol">
      {rows.map((r) => (
        <li key={r.id}>
          <a
            href={`#${r.id}`}
            className={[r.gist ? 'dl' : '', r.id === seen ? 'on' : ''].filter(Boolean).join(' ') || undefined}
            onClick={(e) => {
              e.preventDefault();
              anchorOf(r.id)?.scrollIntoView({ block: 'start' });
            }}
          >
            <small>{r.n ?? <i aria-hidden="true" />}</small>
            <span>
              {r.text}
              {r.gist ? <small>{r.gist}</small> : null}
            </span>
          </a>
        </li>
      ))}
    </ol>
  );
}

function Acts({ v, w }: { readonly v: JournalModel; readonly w: JournalLine }) {
  return (
    <span className="jr-acts">
      <a href={journalHref(v.slug, { day: v.day, v: w.id })}>Read</a>
      <a href={journalHref(v.slug, { day: v.day, cmp: w.id })}>Compare</a>
      {v.writable ? <Rollback v={v} id={w.id} label="Roll back" className="jr-link" /> : null}
    </span>
  );
}

const size = (b: number): string => (b >= 10_240 ? `${Math.round(b / 1024)} KB` : b >= 1024 ? `${(b / 1024).toFixed(1)} KB` : `${b} B`);

function SittingRow({ v, s, current, color, h24 }: { readonly v: JournalModel; readonly s: Sitting<JournalLine>; readonly current: boolean; readonly color: string; readonly h24: boolean }) {
  const [open, setOpen] = useState(false);
  const first = s.writes[0]!;
  const last = s.writes[s.writes.length - 1]!;
  const when = clockText(first.minute, h24) + (s.writes.length > 1 && first.minute !== last.minute ? ` to ${clockText(last.minute, h24)}` : '');
  const rolled = s.writes.some((w) => w.rollback);
  return (
    <li className={current ? 'jr-sit cur' : 'jr-sit'}>
      <i style={{ background: color }} />
      <b>{when}</b>
      {s.change ? <span className={s.change > 0 ? 'jr-d up' : 'jr-d'}>{`${s.change > 0 ? '+' : '−'}${size(Math.abs(s.change))}`}</span> : <span />}
      <span className="jr-who">
        {s.writer}
        {s.writes.length > 1 ? (
          <>
            {' · '}
            <button type="button" className="jr-vlink" aria-expanded={open} onClick={() => setOpen(!open)}>
              {s.writes.length} versions
            </button>
          </>
        ) : null}
        {rolled ? ' · rollback' : ''}
      </span>
      {current ? (
        <span className="jr-acts">
          <span className="pill">Current</span>
        </span>
      ) : (
        <Acts v={v} w={last} />
      )}
      {open ? (
        <ul className="jr-vers">
          {[...s.writes].reverse().map((w, i) => (
            <li key={w.id}>
              <span>{clockText(w.minute, h24)}</span>
              {current && i === 0 ? <span className="pill">Current</span> : <Acts v={v} w={w} />}
            </li>
          ))}
        </ul>
      ) : null}
    </li>
  );
}

function History({ v, writers, h24 }: { readonly v: JournalModel; readonly writers: readonly string[]; readonly h24: boolean }) {
  if (!v.versions.length) return <p className="jr-none">No versions yet.</p>;
  const all = sittings(v.versions, v.day);
  const rows: ReactElement[] = [];
  let on = '';
  all.forEach((s, i) => {
    const day = s.writes[s.writes.length - 1]!.on;
    if (day !== on) {
      rows.push(
        <li key={`day-${day}`} className="jr-hday">
          {day === v.day ? 'This day' : longDay(day).replace(/, \d{4}$/, '')}
        </li>,
      );
      on = day;
    }
    rows.push(<SittingRow key={s.writes[0]!.id} v={v} s={s} current={i === 0} color={writerColor(writers.indexOf(s.writer))} h24={h24} />);
  });
  return <ol className="jr-hist">{rows}</ol>;
}

export function JournalSide({ v, writers, h24 }: { readonly v: JournalModel; readonly writers: readonly string[]; readonly h24: boolean }) {
  const [tab, setTab] = useState<'subjects' | 'history'>(v.body.kind === 'compare' ? 'history' : 'subjects');
  const [open, setOpen] = useState(false);
  const pick = (t: 'subjects' | 'history') => {
    setOpen(t !== tab || !open);
    setTab(t);
  };
  return (
    <aside className={open ? 'jr-side open' : 'jr-side'} aria-label="This day">
      <div className="jr-tabs" role="tablist">
        <button type="button" role="tab" aria-selected={tab === 'subjects'} onClick={() => pick('subjects')}>
          Subjects<em>{v.subjects.length}</em>
        </button>
        <button type="button" role="tab" aria-selected={tab === 'history'} onClick={() => pick('history')}>
          History<em>{v.versions.length}</em>
        </button>
      </div>
      <div className="jr-pane" role="tabpanel">
        {tab === 'subjects' ? <Subjects v={v} h24={h24} /> : <History v={v} writers={writers} h24={h24} />}
      </div>
      {v.words ? (
        <p className="jr-foot">
          {v.words.toLocaleString('en-US')} words{v.versions[0] ? ` · ${size(v.versions[0].size)}` : ''}
        </p>
      ) : null}
    </aside>
  );
}
