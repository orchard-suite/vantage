/**
 * The notes of a thing (VAN-5017), the same on a work item, a request, a
 * goal, a record, a page, and a diagram: the box that writes one, then what
 * waits on someone, what was settled and what came of it, and what only
 * informs, each newest first. What one agent left for the next is one shut
 * line. On an item, one line each for its agents'
 * turns and its history closes them, so the log never stands in front of
 * what people said.
 */
import { FirstSaid } from './first-said.tsx';
import { useEffect, useState, type ReactNode } from 'react';
import type { NoteRow, NotesModel } from '../../../hub/src/web/notes-model.ts';
import type { AgentTurns } from '../../../hub/src/web/item-turns.ts';
import { turnMinutes } from '../../../hub/src/web/item-turns.ts';
import type { HistoryModel, HistoryRow } from '../../../hub/src/web/item-history-model.ts';
import type { TimelineBy } from '../../../hub/src/web/item-timeline.ts';
import { dayOf, minuteText, nearDay } from '../../../hub/src/day.ts';
import { agentWords } from '../lib/people.ts';
import { Segmented } from './controls.tsx';
import { NoteBox, type NoteAbout } from './note-box.tsx';
import { NoteItem, OpenRow, useNamed, type NoteScene } from './note-row.tsx';
import { Time } from './time.tsx';

/** How many notes a group shows before it is asked for the rest. */
const SHOWN = 6;
/** How many changes the history shows before it is asked for the rest. */
const CHANGES_SHOWN = 14;

const plural = (n: number): string => (n === 1 ? '' : 's');

/** When the reader was last here, held from the first read of a page: each read after it is this same visit. */
export function useSince(key: string, since: string | undefined): string | undefined {
  const [held, setHeld] = useState({ key, since });
  if (held.key === key) return held.since;
  setHeld({ key, since });
  return since;
}

/** A part of the notes, named beside its rows. */
export function NoteGroup({ title, open = false, children, more }: { readonly title: string; readonly open?: boolean; readonly children: ReactNode; readonly more?: ReactNode }) {
  return (
    <div className={open ? 'nt-g is-open' : 'nt-g'} role="group" aria-label={title}>
      <h3>{title}</h3>
      {children}
      {more}
    </div>
  );
}

function RowsGroup({ title, rows, scene, since, start = false, capped = false }: { readonly title: string; readonly rows: readonly NoteRow[]; readonly scene: NoteScene; readonly since: string | undefined; readonly start?: boolean; readonly capped?: boolean }) {
  // A link to an older note shows them all, so it lands on the note it names.
  const named = useNamed();
  const [asked, setAsked] = useState(false);
  const all = asked || rows.slice(SHOWN).some((r) => named(r.anchor));
  if (!rows.length) return null;
  const over = capped && !all ? rows.length - SHOWN : 0;
  return (
    <NoteGroup
      title={title}
      open={title === 'Open'}
      more={
        over > 0 ? (
          <button type="button" className="oi-link nt-more" onClick={() => setAsked(true)}>
            {`Show ${over} older note${plural(over)}`}
          </button>
        ) : null
      }
    >
      <ul>
        {(over > 0 ? rows.slice(0, SHOWN) : rows).map((r) => (
          <NoteItem key={r.id} r={r} scene={scene} fresh={!!since && !!r.newAt && r.newAt > since} start={start} />
        ))}
      </ul>
    </NoteGroup>
  );
}

const lasted = (min: number): string => (min < 60 ? `${min} min` : `${Math.floor(min / 60)} h ${min % 60} min`);

/** Each stretch an agent worked, newest first: when, and how long. */
function Turns({ t }: { readonly t: AgentTurns }) {
  return (
    <ul className="nt-turns">
      {t.turns.map((x) => (
        <li key={x.from}>
          <span>
            <Time at={x.from}>{`${nearDay(dayOf(x.from))}, ${minuteText(x.from)}`}</Time> to {x.to ? minuteText(x.to) : 'now'}
          </span>
          <span>{x.to ? lasted(turnMinutes(x)) : 'still going'}</span>
        </li>
      ))}
    </ul>
  );
}

const turnsSay = (t: AgentTurns): string => `${t.turns.length} turn${plural(t.turns.length)}, ${t.minutes ? lasted(t.minutes) : 'still going'}`;

const KIND: Record<TimelineBy, string> = { person: 'People', agent: 'Agents', proof: 'Vantage', tracker: 'Tracker', rule: 'Rules' };

const Change = ({ r }: { readonly r: HistoryRow }) => (
  <li>
    <Time at={r.at}>{minuteText(r.at)}</Time>
    <p>
      <b>{r.shown ? agentWords(r.shown) : r.name}</b> <span className="hi-w" dangerouslySetInnerHTML={{ __html: r.what }} />
      {r.more.map((x, i) => (
        <span key={i} dangerouslySetInnerHTML={{ __html: ` ${x}` }} />
      ))}
    </p>
    {r.first ? <FirstSaid text={r.first} /> : null}
  </li>
);

/** Every change, a day at a time, one kind of writer at a time when asked. */
function History({ h }: { readonly h: HistoryModel }) {
  const [show, setShow] = useState<'all' | TimelineBy>('all');
  const [all, setAll] = useState(false);
  const rows = h.rows.filter((r) => show === 'all' || r.by === show);
  const shown = all ? rows : rows.slice(0, CHANGES_SHOWN);
  const days = [...new Set(shown.map((r) => dayOf(r.at)))];
  return (
    <div className="hi">
      {h.kinds.length > 1 ? <Segmented label="Show" options={[{ label: 'All', value: 'all', pressed: show === 'all' }, ...h.kinds.map((b) => ({ label: KIND[b], value: b, pressed: show === b }))]} onPick={(v) => setShow(v as 'all' | TimelineBy)} /> : null}
      <ol>
        {days.map((day) => (
          <li key={day} className="hi-day">
            <span className="hi-d">{new Date(`${day}T00:00:00Z`).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', timeZone: 'UTC' })}</span>
            <ol>
              {shown
                .filter((r) => dayOf(r.at) === day)
                .map((r, i) => (
                  <Change key={`${r.at}-${i}`} r={r} />
                ))}
            </ol>
          </li>
        ))}
      </ol>
      {rows.length > shown.length ? (
        <button type="button" className="oi-link" onClick={() => setAll(true)}>
          Show the rest
        </button>
      ) : null}
      {h.older > 0 ? <p>{`${h.older} older event${h.older === 1 ? ' is' : 's are'} hidden.`}</p> : null}
    </div>
  );
}

/** A row that holds more of the log than a reader first asks for. */
function QuietRow({ id, head, at, holds = [], children }: { readonly id: string; readonly head: string; readonly at: string; /** The places inside it a link may name. */ readonly holds?: readonly string[]; readonly children: ReactNode }) {
  const here = useNamed();
  const named = here(id) || holds.some(here);
  const [on, setOn] = useState(named);
  useEffect(() => {
    if (named) setOn(true);
  }, [named]);
  return (
    <ul>
      <OpenRow kind="quiet" id={id} head={head} at={at} on={on} press={() => setOn(!on)}>
        <div className="nt-in" id={`${id}-in`}>
          {children}
        </div>
      </OpenRow>
    </ul>
  );
}

/** What the page around the notes adds to each. */
export type SceneAround = Partial<Pick<NoteScene, 'link' | 'about' | 'part' | 'peek' | 'after' | 'extra'>>;

export interface NotesAround {
  /** What the box says under its words: what a new note points at. */
  readonly about?: NoteAbout;
  readonly onDone?: () => void;
  /** Under the box, what else its team may answer with. */
  readonly under?: ReactNode;
  /** What the agents reported of their runs, inside their turns. */
  readonly work?: { readonly head: string; readonly at: string; readonly body: ReactNode } | undefined;
  /** Open threads start opened, on a page that has few. */
  readonly start?: boolean;
  readonly scene?: SceneAround;
  /** More parts, after the last. */
  readonly children?: ReactNode;
}

/** Where a note is on this page. */
const linkHere = (r: NoteRow): string => `${location.origin}${location.pathname}${location.search}#${r.anchor}`;

/** What every note of a page shares, which a note opened somewhere else on it reads too. */
export const sceneOf = (m: NotesModel, around: SceneAround = {}): NoteScene => ({ port: m.port, api: m.api, as: m.write?.as ?? 'note', ...(m.write?.ask ? { ask: true as const } : {}), ...(m.write?.to ? { to: m.write.to } : {}), ...(m.write?.mails ? { mails: true as const } : {}), may: !!m.write, canEdit: !!m.canEdit, link: linkHere, ...around });

export function Notes({ m, since, about, onDone, under, work, start = false, scene: more, children }: { readonly m: NotesModel; readonly since: string | undefined } & NotesAround) {
  const scene = sceneOf(m, more);
  const of = (group: NoteRow['group']): readonly NoteRow[] => m.rows.filter((r) => r.group === group);
  const last = m.turns?.turns[0];
  const left = of('work');
  const h = m.history;
  return (
    <div className="nt">
      {m.write ? <NoteBox at={scene} reach={m.write.reach} about={about} {...(onDone ? { onDone } : {})} /> : null}
      {under}
      <RowsGroup title="Open" rows={of('open')} scene={scene} since={since} start={start} />
      <RowsGroup title="Settled" rows={of('settled')} scene={scene} since={since} capped />
      <RowsGroup title="Notes" rows={of('notes')} scene={scene} since={since} capped />
      {left.length ? (
        <NoteGroup title="For the agent">
          <QuietRow id="for-agent" head={`${left.length} note${plural(left.length)} for whoever works on this next`} at={left[0]!.at} holds={left.map((r) => r.anchor)}>
            <ul>
              {left.map((r) => (
                <NoteItem key={r.id} r={r} scene={scene} fresh={false} />
              ))}
            </ul>
          </QuietRow>
        </NoteGroup>
      ) : null}
      {last || work ? (
        <NoteGroup title="Agent work">
          <QuietRow id="runs" head={m.turns ? turnsSay(m.turns) : work!.head} at={last ? (last.to ?? last.from) : work!.at}>
            {m.turns ? <Turns t={m.turns} /> : null}
            {work?.body}
          </QuietRow>
        </NoteGroup>
      ) : null}
      {h?.rows.length ? (
        <NoteGroup title="History">
          <QuietRow id="history" head={`${h.total} change${plural(h.total)}`} at={h.rows[0]!.at}>
            <History h={h} />
          </QuietRow>
        </NoteGroup>
      ) : null}
      {children}
    </div>
  );
}
