/**
 * Orchestrate's tray (VAN-3166 points 5 and 6, VAN-0032): one tray beside
 * the board, and the stop of the loop in view picks what it holds. Take in
 * gives each new thing one answer; Shape says whose move each shaping is;
 * Line up orders the epics by dragging; Plan starts a draft sprint; Run is
 * every gate the reader holds; Prove takes a look at what shipped; Review
 * opens a closed sprint; the Shelf says what brings each thing back. Each
 * act goes through the hub's own verbs.
 */
import { WriteError } from '../kit/controls.tsx';
import { useState, type ReactNode } from 'react';
import { LANE_WORD } from '../../../hub/src/desk/words.ts';
import type { ZoomRow } from '../../../hub/src/web/orchestrate-zoom.ts';
import type { ShelfRow } from '../../../hub/src/tracking/zoom-read.ts';
import { send } from '../lib/api.ts';
import { useWrite } from '../lib/write.ts';
import { AfterPick, GateBtn, moveBy, SheetBtn, SprintPick, StartSprintBtn, StepsBtn, useSteps } from './orchestrate-acts.tsx';
import { Waits } from './orchestrate-lines.tsx';
import { asksOf, byLineup, dayWords, daysOf, draftsOf, epicsIn, sprintsOf, plain, type Board, type Epic } from './orchestrate-model.ts';

const enc = encodeURIComponent;

/** One row of a tray: its name, a word beside it, a line under it, and its acts when it is the one in hand. */
function Tr({ t, sub, f, fcls, on, drag, onPick, children, ...rest }: { readonly t: ReactNode; readonly sub?: string | undefined; readonly f?: ReactNode; readonly fcls?: string | undefined; readonly on?: boolean | undefined; readonly drag?: boolean | undefined; readonly onPick?: (() => void) | undefined; readonly children?: ReactNode } & React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div className={`oz-tr${on ? ' on' : ''}${drag ? ' drag' : ''}`} {...rest}>
      <span className="t">
        {onPick && !on ? (
          <button type="button" className="oz-pickrow" onClick={onPick}>
            {t}
          </button>
        ) : (
          t
        )}
        {sub ? <span>{sub}</span> : null}
      </span>
      {f ? <span className={`f${fcls ? ` ${fcls}` : ''}`}>{f}</span> : null}
      {children ? <span className="row">{children}</span> : null}
    </div>
  );
}

const plural = (n: number, w: string): string => `${n} ${w}${n === 1 ? '' : 's'}`;
const laneName = (b: Board, id?: string): string | undefined => (id ? b.lanes.get(id)?.name : undefined);
const inView = <T extends { readonly lane?: string }>(b: Board, rows: readonly T[]): T[] => rows.filter((r) => !b.m.lane || r.lane === b.m.lane);

/** The one row in hand, by key; the first until another is picked. */
function useHand(rows: readonly { readonly key: string }[]): readonly [string | undefined, (k: string) => void] {
  const [hand, setHand] = useState<string | undefined>(undefined);
  return [hand && rows.some((r) => r.key === hand) ? hand : rows[0]?.key, setHand];
}

const More = ({ n }: { readonly n: number }) => (n > 0 ? <div className="oz-tfoot">{n} more</div> : null);

function TakeIn({ b }: { readonly b: Board }) {
  const rows = inView(b, b.m.trays.takein.rows);
  const total = b.m.lane ? rows.length : b.m.trays.takein.total;
  const [hand, setHand] = useHand(rows);
  const lineup = lineupRows(b).map((e) => ({ key: e.stream.key, name: e.stream.short ?? e.stream.title }));
  return (
    <>
      <h3>
        Take in <span>{total ? `${total} wait${total === 1 ? 's' : ''} for an answer` : 'nothing new'}</span>
      </h3>
      <p>Each new thing gets one answer. None is lost if you skip it.</p>
      {rows.map((r) => (
        <Tr key={r.key} t={r.title} sub={laneName(b, r.lane)} f={r.says} on={r.key === hand} onPick={() => setHand(r.key)}>
          {r.key === hand ? (
            <>
              <SprintPick item={r.key} sprints={sprintsOf(b, r.lane)} primary />
              <AfterPick item={r.key} scope={b.m.steer} lineup={lineup} />
              <a className="btn" href={r.href}>
                Shape
              </a>
              <SheetBtn ask={{ kind: 'shelf', on: 'item', key: r.key }} label="Shelf" />
              <StepsBtn label="Close" run={async () => void (await moveBy(r.key, (m) => m.toClass === 'parked', 'Closed from Take in, in Orchestrate.', 'closed'))} />
            </>
          ) : null}
        </Tr>
      ))}
      <More n={total - rows.length} />
    </>
  );
}

function Shape({ b }: { readonly b: Board }) {
  const rows = inView(b, b.m.trays.shape.rows);
  const total = b.m.lane ? rows.length : b.m.trays.shape.total;
  return (
    <>
      <h3>
        Shape <span>{total ? `${total} being shaped` : 'nothing being shaped'}</span>
      </h3>
      <p>What is being shaped, and whose move it is.</p>
      {rows.map((r, i) => (
        <Tr key={r.key} t={r.title} sub={laneName(b, r.lane)} f={r.says}>
          <a className={`btn${i ? '' : ' primary'}`} href={r.href}>
            Pick
          </a>
        </Tr>
      ))}
      <More n={total - rows.length} />
    </>
  );
}

/** The epics in lineup order: the lineup's own first, then the rest in the hub's order. */
function lineupRows(b: Board): Epic[] {
  const open = epicsIn(b, b.m.lane).filter((e) => e.group !== 'shipped');
  return [...open].sort(byLineup);
}

/** Where an epic stands, as one line of the lineup. */
function standsLine(b: Board, e: Epic): { readonly f: ReactNode; readonly cls?: string } {
  if (e.sprint) return { f: `Building, in the ${e.sprint.title}` };
  if (e.walkin) return { f: 'Building, one item at a time' };
  if (e.group === 'you') return { f: 'Something waits on you', cls: 'you' };
  if (e.group === 'waiting' && e.waits.length) return { f: <Waits list={e.waits} /> };
  if (e.group === 'building') return { f: 'Building' };
  return { f: 'Nobody is on it' };
}

function Lineup({ b }: { readonly b: Board }) {
  const m = b.m;
  const w = useWrite();
  const [edit, setEdit] = useState(false);
  const [all, setAll] = useState(false);
  const [drag, setDrag] = useState<{ readonly key: string; readonly at?: number } | null>(null);
  const ordered = lineupRows(b);
  const placed = ordered.filter((e) => e.ord !== undefined);
  const list = placed.length ? placed : edit ? ordered : [];
  const shown = all ? list : list.slice(0, edit ? 12 : 5);
  const close = ordered.filter((e) => e.group === 'ready' && e.likely > 0 && e.likely <= 30);
  const name = (e: Epic): string => e.stream.short ?? e.stream.title;
  const drop = (at: number): void => {
    if (!drag || !m.steer) return;
    const rest = shown.filter((e) => e.stream.key !== drag.key);
    const place = at <= 0 ? 'first' : { after: rest[Math.min(at, rest.length) - 1]!.stream.key };
    setDrag(null);
    void w.run('POST', `/api/v1/steering/${enc(m.steer)}/lineup`, { item: drag.key, place });
  };
  const moving = drag && drag.at !== undefined ? shown.find((e) => e.stream.key === drag.key) : undefined;
  const bumped = drag?.at !== undefined ? shown.filter((e) => e.stream.key !== drag.key)[drag.at] : undefined;
  const across = m.lineup ? `across ${m.lineup.name}` : m.lane ? `in ${laneName(b, m.lane) ?? 'this program'}` : 'across every program';
  const foot = !ordered.length ? null : (
    <div className="oz-tfoot">
      Close to done: {plural(close.length, 'epic')}, each 30 m or less
      <span className="sp" />
      {close.length ? <CloseToDone b={b} epics={close} /> : null}
    </div>
  );
  if (!list.length)
    return (
      <>
        <h3>
          Lineup <span>{across}</span>
        </h3>
        <p>{ordered.length ? `You have set no lineup. The hub orders all ${plural(ordered.length, 'epic')} by its own rules.` : m.lane && plain(b, m.lane) ? 'This place keeps plain lists, so it needs no lineup.' : 'A lineup puts epics in order, and there are none here.'}</p>
        {m.steer && ordered.length ? (
          <button type="button" className="btn primary" onClick={() => setEdit(true)}>
            Set your lineup
          </button>
        ) : null}
        {foot}
      </>
    );
  return (
    <>
      <h3>
        Lineup <span>{across}</span>
        <span className="sp" />
        {m.steer ? (
          <button type="button" className="more" onClick={() => setEdit(!edit)}>
            {edit ? 'Done' : 'Edit'}
          </button>
        ) : null}
      </h3>
      <p>{m.steer ? 'Drag to change it. The page says what a move does before you drop.' : 'No area here keeps a lineup you may change.'}</p>
      {shown.map((e, i) => {
        const s = standsLine(b, e);
        return (
          <Tr
            key={e.stream.key}
            t={
              <>
                <span className="num">{e.ord ?? i + 1}</span> {name(e)}
              </>
            }
            sub={e.program.name}
            f={s.f}
            {...(s.cls ? { fcls: s.cls } : {})}
            drag={drag?.key === e.stream.key}
            draggable={!!m.steer}
            onDragStart={(ev) => {
              ev.dataTransfer.effectAllowed = 'move';
              setDrag({ key: e.stream.key });
            }}
            onDragOver={(ev) => {
              if (!drag) return;
              ev.preventDefault();
              const at = shown.filter((x) => x.stream.key !== drag.key).findIndex((x) => x.stream.key === e.stream.key);
              if (at >= 0 && at !== drag.at) setDrag({ key: drag.key, at });
            }}
            onDragEnd={() => setDrag(null)}
            onDrop={(ev) => {
              ev.preventDefault();
              if (drag?.at !== undefined) drop(drag.at);
            }}
          >
            {edit && placed.length ? (
              <button type="button" className="btn" disabled={w.busy} onClick={() => void w.run('POST', `/api/v1/steering/${enc(m.steer!)}/lineup`, { item: e.stream.key, place: 'out' })}>
                Take out
              </button>
            ) : null}
          </Tr>
        );
      })}
      {moving && bumped && drag?.at !== undefined ? (
        <div className="oz-hint">
          Dropping {name(moving)} at {drag.at + 1}: {name(bumped)} moves to {drag.at + 2}. Nothing stops.
        </div>
      ) : null}
      <WriteError text={w.error ?? null} />
      <div className="oz-tfoot">
        {list.length > shown.length ? (
          <button type="button" className="more" onClick={() => setAll(true)}>
            {list.length - shown.length} more in your lineup
          </button>
        ) : null}
        {ordered.length > list.length ? <span>{ordered.length - list.length} more follow in the hub’s order</span> : null}
        <span className="sp" />
      </div>
      {foot}
    </>
  );
}

/** Add to a sprint, for epics close to done: each one's open parts join the sprint picked. */
function CloseToDone({ b, epics }: { readonly b: Board; readonly epics: readonly Epic[] }) {
  const s = useSteps();
  const [open, setOpen] = useState(false);
  const sprints = sprintsOf(b, b.m.lane).filter((x) => x.state !== 'closed');
  if (!open)
    return (
      <button type="button" className="btn" onClick={() => setOpen(true)}>
        Add to a sprint
      </button>
    );
  const parts = epics.flatMap((e) => e.run.filter((c) => !c.plan && !c.live).map((c) => c.key));
  return (
    <span className="oz-pick">
      {sprints.length ? (
        <select aria-label="Add to a sprint" disabled={s.busy} defaultValue="" onChange={(ev) => void s.run(async () => void (await Promise.all(parts.map((item) => send('PUT', '/api/v1/items', { item, plan: ev.target.value }))))).then((ok) => ok && setOpen(false))}>
          <option value="" disabled>
            Add {plural(parts.length, 'part')} to…
          </option>
          {sprints.map((x) => (
            <option key={x.key} value={x.key}>
              {x.title}
              {x.state === 'draft' ? ' (draft)' : ''}
            </option>
          ))}
        </select>
      ) : (
        <span>No sprint is open here.</span>
      )}
      <button type="button" className="more" onClick={() => setOpen(false)}>
        Cancel
      </button>
      <WriteError text={s.error ?? null} />
    </span>
  );
}

function Plan({ b }: { readonly b: Board }) {
  const drafts = draftsOf(b, b.m.lane);
  return (
    <>
      <h3>
        Plan <span>{drafts.length ? `${plural(drafts.length, 'draft')} wait${drafts.length === 1 ? 's' : ''} to start` : 'no draft sprint'}</span>
      </h3>
      {drafts.length ? null : <p>A draft sprint shows here until it starts.</p>}
      {drafts.map((s, i) => (
        <Tr key={s.key} t={s.title} sub={laneName(b, s.lane)} f={`${daysOf(s)} · ${plural(s.items, 'item')}`} on={i === 0}>
          <StartSprintBtn sprint={s.key} primary={i === 0} />
          <a className="btn" href={s.href}>
            Open the draft
          </a>
        </Tr>
      ))}
    </>
  );
}

const ACT_WORD: Readonly<Record<string, string>> = { start: 'start', nudge: 'looks stuck' };

/** What waits on the reader, as their Inbox counts and orders it, then the work ready to start and the builders that look stuck. */
function Run({ b }: { readonly b: Board }) {
  const { work, schedule, lane } = b.m;
  const asks = work.rows.filter((r) => r.state === 'you' && (!lane || r.lane === lane)).sort((x, y) => (x.rank ?? 1e6) - (y.rank ?? 1e6));
  const says = new Map(asksOf(schedule.moves).map((x) => [x.key, x.says]));
  const starts = schedule.moves.filter((x) => x.act === 'start');
  const nudges = schedule.moves.filter((x) => x.act === 'nudge');
  return (
    <>
      <h3>
        Your move <span>{asks.length || ''}</span>
      </h3>
      {asks.length || starts.length || nudges.length ? null : <p>Nothing waits on your move. Questions, reviews, approvals, rulings, applies, and builders that look stuck show here.</p>}
      {asks.map((r, i) => (
        <Tr key={`${r.key}-${r.off ? 'ask' : 'item'}`} t={r.title} sub={laneName(b, r.lane)} f={says.get(r.key)} fcls="you" on={i === 0}>
          <a className={`btn${i ? '' : ' primary'}`} href={r.href}>
            {r.ask ? LANE_WORD[r.ask] : 'Open'}
          </a>
        </Tr>
      ))}
      {[...starts, ...nudges].map((x) => (
        <Tr key={`${x.key}-${x.act}`} t={x.title} sub={ACT_WORD[x.act]} f={x.says}>
          <GateBtn move={x} primary={false} />
        </Tr>
      ))}
    </>
  );
}

function Prove({ b }: { readonly b: Board }) {
  const rows = inView(b, b.m.trays.prove.rows);
  const total = b.m.lane ? rows.length : b.m.trays.prove.total;
  const [hand, setHand] = useHand(rows);
  const acts = (r: ZoomRow) =>
    r.works ? (
      <>
        <StepsBtn primary label="It works" run={async () => void (await moveBy(r.key, (m) => m.toClass === 'done', 'It works: a person looked, from Prove in Orchestrate.', 'closed as done'))} />
        <a className="btn" href={r.href}>
          Not yet
        </a>
      </>
    ) : (
      <a className="btn" href={r.href}>
        Open
      </a>
    );
  return (
    <>
      <h3>
        Prove <span>{total ? `${total} wait${total === 1 ? 's' : ''} for your look` : 'nothing waits for your look'}</span>
      </h3>
      {rows.map((r) => (
        <Tr key={r.key} t={r.title} sub={laneName(b, r.lane)} f={r.says} on={r.key === hand} onPick={() => setHand(r.key)}>
          {r.key === hand ? acts(r) : null}
        </Tr>
      ))}
      <More n={total - rows.length} />
    </>
  );
}

function Review({ b }: { readonly b: Board }) {
  const closed = sprintsOf(b, b.m.lane).filter((s) => s.state === 'closed');
  return (
    <>
      <h3>
        Review <span>{closed.length ? plural(closed.length, 'closed sprint') : 'no closed sprints yet'}</span>
      </h3>
      {closed.length ? null : <p>A closed sprint shows what was promised, added, removed, shipped, and carried, and where the time went.</p>}
      {closed.map((s) => (
        <Tr key={s.key} t={s.title} sub={s.end ? `closed ${dayWords(s.end)}` : 'closed'} f={`${plural(s.items, 'item')} · ${s.shipped} shipped`}>
          <a className="btn" href={s.href}>
            Open the review
          </a>
        </Tr>
      ))}
    </>
  );
}

/** What brings a thing on the shelf back, in words. */
export function comesBack(b: Board, r: Pick<ShelfRow, 'until' | 'untilItem'>): string {
  const u = r.until;
  if (!u || u === 'owner') return 'Only you bring it back';
  if (/^\d{4}-\d{2}-\d{2}$/.test(u)) return `Comes back ${dayWords(u)}`;
  const sprint = b.m.sprints.some((s) => s.key === u);
  return `Comes back when ${r.untilItem?.title ?? u} ${sprint ? 'closes' : 'ships'}`;
}

/** Bring back: the item returns to the state it left, and its shelf label comes off. */
export async function bringBack(r: Pick<ShelfRow, 'key' | 'back'>): Promise<void> {
  await moveBy(r.key, (m) => (r.back ? m.to === r.back.state : m.toClass === 'not-started'), 'Brought back from the shelf, in Orchestrate.', 'brought back');
  await send('PUT', '/api/v1/items', { item: r.key, labels: { shelf: null } });
}

function Shelf({ b }: { readonly b: Board }) {
  const rows = inView(b, b.m.shelf);
  return (
    <>
      <h3>
        Shelf <span>{rows.length || ''}</span>
      </h3>
      <p>{rows.length ? 'Each thing says what brings it back.' : 'Nothing is on the shelf. Shelve a thing from its line, and say what brings it back.'}</p>
      {rows.map((r) => {
        const words = comesBack(b, r);
        const mine = !r.until || r.until === 'owner';
        return (
          <Tr key={r.key} t={<a href={r.href}>{r.title}</a>} sub={laneName(b, r.lane) ?? r.what} f={words}>
            {mine ? <StepsBtn label="Bring back" run={() => bringBack(r)} /> : null}
          </Tr>
        );
      })}
    </>
  );
}

const TRAYS = { takein: TakeIn, shape: Shape, lineup: Lineup, plan: Plan, run: Run, prove: Prove, review: Review, shelf: Shelf } as const;

/** The tray for the stop in view. */
export function Tray({ b }: { readonly b: Board }) {
  const Body = TRAYS[b.m.stop];
  return <Body b={b} />;
}

