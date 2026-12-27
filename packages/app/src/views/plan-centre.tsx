/**
 * A plan, read from top to foot (VAN-3180, VAN-3211): its name and what it
 * is for, how much of it can start and how long it takes, then its work in
 * the order it runs. A draft is filled, reordered, and started here; a
 * running plan shows what is building and what needs its reader; a finished
 * one shows how it went. Orchestrate's Plans tab and a plan's own page draw
 * this one part.
 */
import { Fragment, useEffect, useRef, useState, type DragEvent, type FormEvent, type ReactNode } from 'react';
import type { WorkGroup } from '../../../hub/src/web/sprint-page.ts';
import type { PlanPageModel } from '../../../hub/src/web/plan-page.ts';
import type { SprintRow } from '../../../hub/src/web/sprint-page.ts';
import type { StartAnswer } from '../../../hub/src/tracking/start.ts';
import type { ViewOf } from '../../../hub/src/web/views.ts';
import { send } from '../lib/api.ts';
import { useActs } from '../lib/acts.tsx';
import { navigate } from '../lib/router.ts';
import { readStart, useStarted } from '../lib/started.ts';
import { useWrite } from '../lib/write.ts';
import { Icon } from '../kit/icon.tsx';
import { count, hours, typeWord } from './orchestrate-model.ts';
import { Dot, Drop, item, Line, put, Toast, useRuns, type Oz } from './orchestrate-kit.tsx';
import { readAgain, Refresh } from './orchestrate-refresh.tsx';
import { runFix, StartAsk } from './start-ask.tsx';
import { SprintReview } from './sprint-review.tsx';
import { Waits } from './plan-waits.tsx';

const KEY = /^[A-Za-z][A-Za-z0-9]*-\d+$/;
const TEXT = 'text/x-item';

/** The moves of a plan, by the state each goes to. */
const moveTo = (key: string, to: string, note?: string): Promise<unknown> => send('POST', `${item(key)}/move`, { to, ...(note ? { note } : {}) });

/** Stops a running plan: its builders first, then the plan goes back to ready. */
async function stopPlan(m: Pick<PlanPageModel, 'key'>): Promise<void> {
  await send('POST', `${item(m.key)}/abort`, { note: 'Stopped from Orchestrate.' });
  await moveTo(m.key, 'draft', 'Stopped from Orchestrate.');
}

export interface PlanProps {
  readonly m: PlanPageModel;
  readonly run: Oz['run'];
  readonly busy: string | undefined;
  /** The most builders the house lets run at once. */
  readonly limit?: number | undefined;
  /** Opens a plan in place of this one, or the list of them. */
  readonly open: (key?: string) => void;
}

export function PlanCentre(o: PlanProps) {
  const { m } = o;
  const [adding, setAdding] = useState(false);
  const rows = m.sprint.rows;
  const open = rows.filter((r) => r.group !== 'shipped');
  const empty = !open.length && m.state !== 'closed' && m.state !== 'running';
  return (
    <>
      <Head {...o} total={open.length} adding={adding} setAdding={setAdding} />
      <Refresh m={m} run={o.run} busy={o.busy} />
      {adding || (empty && m.fills) ? <AddWork m={m} run={o.run} close={() => setAdding(false)} /> : null}
      {m.state === 'closed' ? (
        <div className="oz-review">
          <SprintReview m={m} />
        </div>
      ) : empty ? (
        <p className="oz-empty">{rows.length ? 'Everything in it has shipped.' : 'Nothing is in it yet. Pick work on the Work tab, or type a title or a key above.'}</p>
      ) : (
        <Rows {...o} />
      )}
    </>
  );
}

/* The head: the plan's name, what it is for, how far along it is, and its acts. */

function Head({ m, run, busy, open, total, adding, setAdding }: PlanProps & { readonly total: number; readonly adding: boolean; readonly setAdding: (on: boolean) => void }) {
  const [edit, setEdit] = useState<'name' | 'about' | undefined>(undefined);
  const s = m.sprint;
  const c = s.head.counts;
  const may = (x: PlanPageModel['moves'][number]): boolean => m.moves.includes(x);
  const live = m.state === 'running';
  const all = c.you + c.building + c.ready + c.waiting + c.shipped;
  const share = (n: number): string => `${(100 * n) / (all || 1)}%`;
  const start = (): void => void run('Starting the plan', async () => { await moveTo(m.key, 'running'); return { text: `${m.title} is running.` }; });
  const back = (): void => void run('Bringing it back', async () => { await moveTo(m.key, 'draft'); return { text: `${m.title} is back, ready to start.` }; });
  return (
    <div className="ph">
      <div className="r">
        {edit === 'name' ? <Rename m={m} run={run} close={() => setEdit(undefined)} /> : <h2>{m.title}</h2>}
        {m.fills ? (
          <button type="button" className="btn" aria-expanded={adding} onClick={() => setAdding(!adding)}>
            Add work
          </button>
        ) : null}
        {m.refreshes ? (
          <button type="button" className="btn" title="An agent reads every item and its code, and says what to change" disabled={busy !== undefined || m.refresh?.state === 'reading'} onClick={() => void run('Starting to read', async () => void (await readAgain(m.key)))}>
            Refresh
          </button>
        ) : null}
        {m.state === 'draft' && may('run') ? (
          <button type="button" className="btn p" disabled={busy !== undefined || !total} onClick={start}>
            Start {total}
          </button>
        ) : null}
        {live && s.head.stopped ? (
          <button type="button" className="btn p" disabled={busy !== undefined} onClick={() => void run('Starting it again', async () => void (await put({ item: m.key, start: true })))}>
            Start again
          </button>
        ) : null}
        {live && !s.head.stopped && may('stop') ? <Stop m={m} run={run} busy={busy} /> : null}
        {(m.state === 'closed' || m.state === 'aside') && may('back') ? (
          <button type="button" className={`btn${m.state === 'aside' ? ' p' : ''}`} disabled={busy !== undefined} onClick={back}>
            Bring it back
          </button>
        ) : null}
        <More m={m} run={run} open={open} edit={setEdit} total={total} />
      </div>
      {edit === 'about' ? (
        <About m={m} run={run} close={() => setEdit(undefined)} />
      ) : m.goal || m.from?.name || m.cadence ? (
        <p>
          {m.goal ? `${m.goal.replace(/\.$/, '')}. ` : ''}
          {m.from?.name && !live ? (
            <>
              Filled from the {m.from.kind === 'epic' ? 'epic' : 'view'} {m.from.href ? <a href={m.from.href}>{m.from.name}</a> : m.from.name}.{' '}
            </>
          ) : null}
          {m.cadence ? `Every ${m.cadence === 'weekly' ? 'week' : m.cadence === 'monthly' ? 'month' : 'two weeks'}${m.dates ? `, ${m.dates}` : ''}.` : m.dates ? `${m.dates}.` : ''}
        </p>
      ) : null}
      {live ? (
        <>
          <div className="facts">
            <span>
              <b>
                {c.shipped} of {all}
              </b>{' '}
              shipped
            </span>
            <span>
              <b>{c.building}</b> {c.building === 1 ? 'builder' : 'builders'} at work
            </span>
            {c.you ? (
              <span>
                <b>{c.you}</b> {c.you === 1 ? 'needs' : 'need'} you
              </span>
            ) : null}
            {m.starter ? (
              <span>
                Started by <b>{m.starter}</b>
              </span>
            ) : null}
            {m.likely ? (
              <span>
                Likely done <b>{m.likely}</b>
              </span>
            ) : null}
          </div>
          <span className="bar" aria-hidden="true">
            <i style={{ width: share(c.shipped), background: 'var(--group-shipped)' }} />
            <i style={{ width: share(c.building), background: 'var(--group-building)' }} />
            <i style={{ width: share(c.you), background: 'var(--group-you)' }} />
          </span>
        </>
      ) : m.state === 'closed' ? (
        <Ended m={m} />
      ) : total ? (
        <div className="facts">
          <span>
            <b>{m.open.now}</b> can start now
          </span>
          <span>
            <b>{m.open.waits}</b> {m.open.waits === 1 ? 'waits' : 'wait'} on others in it
          </span>
          {m.open.outside ? (
            <span>
              <b>{m.open.outside}</b> {m.open.outside === 1 ? 'waits' : 'wait'} on work outside it
            </span>
          ) : null}
          {m.agent.minutes ? (
            <span>
              About <b>{hours(m.agent.minutes)}</b> of agent work{m.agent.unmeasured ? `, with ${m.agent.unmeasured} not measured` : ''}
            </span>
          ) : null}
          <span>
            {m.checked ? m.checked.says === 'just now' ? <>Checked <b>just now</b></> : <>Last checked <b>{m.checked.says}</b></> : 'Never checked'}
            {m.checked?.shipped ? `. ${m.checked.shipped} ${m.checked.shipped === 1 ? 'has' : 'have'} shipped since` : ''}
          </span>
        </div>
      ) : null}
    </div>
  );
}

/** How a finished plan went, in its numbers. */
function Ended({ m }: { readonly m: PlanPageModel }) {
  const r = m.sprint.review;
  if (!r) return null;
  const facts: readonly (readonly [number, string])[] = r.never
    ? [[r.shipped, 'shipped while it was a draft'], [r.work.length - r.shipped, 'still open, in no plan']]
    : [[r.promised, 'at the start'], [r.added, 'added'], [r.removed, 'taken out'], [r.shipped, 'shipped'], [r.moved, r.next ? `moved to ${r.next}` : 'moved on']];
  return (
    <div className="facts">
      <span>
        Finished <b>{r.closed}</b>
        {r.byHub ? ' by the hub' : r.byYou ? ' by you' : ''}
      </span>
      {facts.map(([n, w]) => (
        <span key={w}>
          <b>{n}</b> {w}
        </span>
      ))}
    </div>
  );
}

/** Stop asks first: it says what stops and what stays, in a box under its button. */
function Stop({ m, run, busy }: Pick<PlanProps, 'm' | 'run' | 'busy'>) {
  const s = m.sprint.stop;
  const n = s?.building.length ?? 0;
  return (
    <Drop label="Stop" chevron={false} disabled={busy !== undefined} right>
      {(close) => (
        <div className="oz-ask">
          <p>
            {n ? `${count(n, 'builder')} ${n === 1 ? 'stops' : 'stop'} now, and what ${n === 1 ? 'it' : 'they'} saved is kept.` : 'Nothing is building now.'} The plan goes back to Ready to start with its {count(s?.open ?? 0, 'open item')}.
          </p>
          <button
            type="button"
            className="btn p"
            onClick={() => {
              close();
              void run('Stopping', async () => {
                await stopPlan(m);
                return `${m.title} stopped. It is ready to start again.`;
              });
            }}
          >
            Stop it
          </button>
        </div>
      )}
    </Drop>
  );
}

/** What a plan takes besides its main acts. */
function More({ m, run, open, edit, total }: Pick<PlanProps, 'm' | 'run' | 'open'> & { readonly edit: (what: 'name' | 'about') => void; readonly total: number }) {
  const may = (x: PlanPageModel['moves'][number]): boolean => m.moves.includes(x);
  const away = may('away') || (m.state === 'running' && may('stop'));
  const { like } = m.sprint;
  return (
    <Drop label={<Icon name="more" size={16} />} className="btn g" title="More" chevron={false} right>
      {(close) => {
        const act = (fn: () => void) => (): void => {
          close();
          fn();
        };
        return (
          <>
            {m.fills || m.moves.length ? (
              <>
                <Line text="Rename" onPick={act(() => edit('name'))} />
                <Line text="Change its goal or dates" onPick={act(() => edit('about'))} />
              </>
            ) : null}
            {m.state === 'draft' && may('run')
              ? m.running.map((r) => (
                  <Line
                    key={r.key}
                    text={m.running.length === 1 ? 'Stop another plan and start this one' : `Stop ${r.title} and start this one`}
                    small={m.running.length === 1 ? r.title : undefined}
                    onPick={act(
                      () =>
                        void run(`Stopping ${r.title}`, async () => {
                          await stopPlan(r);
                          await moveTo(m.key, 'running');
                          return `${r.title} stopped, and ${m.title} is running.`;
                        }),
                    )}
                  />
                ))
              : null}
            <Line
              text="Copy it"
              small="Its goal and where it was filled from, with nothing in it"
              onPick={act(
                () =>
                  void run('Copying it', async () => {
                    const { key } = await put({ kind: like.kind, title: like.title, labels: like.labels, owner: 'me' });
                    open(key);
                    return `${like.title} is ready to fill.`;
                  }),
              )}
            />
            <Line text="Its history and fields" href={m.edit} />
            {away ? (
              <>
                <hr />
                <Line
                  text="Put it away"
                  small={`${total ? `Its ${count(total, 'item')} stay${total === 1 ? 's' : ''} in it. ` : ''}Bring it back any time.`}
                  onPick={act(
                    () =>
                      void run('Putting it away', async () => {
                        if (m.state === 'running') await stopPlan(m);
                        await moveTo(m.key, 'aside');
                        return { text: `${m.title} is put away with its ${count(total, 'item')}.`, undo: async () => void (await moveTo(m.key, 'draft')) };
                      }),
                  )}
                />
              </>
            ) : null}
          </>
        );
      }}
    </Drop>
  );
}

function Rename({ m, run, close }: Pick<PlanProps, 'm' | 'run'> & { readonly close: () => void }) {
  const [title, setTitle] = useState(m.title);
  const box = useRef<HTMLInputElement>(null);
  useEffect(() => box.current?.select(), []);
  const save = (e: FormEvent): void => {
    e.preventDefault();
    close();
    const to = title.trim();
    if (to && to !== m.title) void run('Renaming it', async () => void (await put({ item: m.key, title: to })));
  };
  return (
    <form className="oz-title" onSubmit={save}>
      <input ref={box} value={title} aria-label="The plan's name" onChange={(e) => setTitle(e.target.value)} onKeyDown={(e) => e.key === 'Escape' && close()} />
      <button type="submit" className="btn s">
        Save
      </button>
    </form>
  );
}

const CADENCE = [['', 'Once'], ['weekly', 'Every week'], ['every two weeks', 'Every two weeks'], ['monthly', 'Every month']] as const;

/** A plan's goal, and its dates where it has them. */
function About({ m, run, close }: Pick<PlanProps, 'm' | 'run'> & { readonly close: () => void }) {
  const [v, set] = useState({ goal: m.goal ?? '', start: m.start ?? '', end: m.end ?? '', cadence: m.cadence ?? '' });
  const field = (k: keyof typeof v) => ({ value: v[k], onChange: (e: { readonly target: { readonly value: string } }) => set({ ...v, [k]: e.target.value }) });
  const save = (e: FormEvent): void => {
    e.preventDefault();
    close();
    void run('Saving it', async () => void (await put({ item: m.key, labels: Object.fromEntries(Object.entries(v).map(([k, x]) => [k, x.trim() || null])) })));
  };
  return (
    <form className="oz-about" onSubmit={save}>
      <label className="wide">
        What it is for
        <input type="text" autoFocus {...field('goal')} />
      </label>
      <label>
        Starts
        <input type="date" {...field('start')} />
      </label>
      <label>
        Ends
        <input type="date" {...field('end')} />
      </label>
      <label>
        Comes round
        <select {...field('cadence')}>
          {CADENCE.map(([id, text]) => (
            <option key={id} value={id}>
              {text}
            </option>
          ))}
        </select>
      </label>
      <button type="submit" className="btn s p">
        Save
      </button>
      <button type="button" className="btn s g" onClick={close}>
        Cancel
      </button>
    </form>
  );
}

/** Add work: a key joins the plan, and a title makes new work in it. */
function AddWork({ m, run, close }: Pick<PlanProps, 'm' | 'run'> & { readonly close: () => void }) {
  const { create } = useActs();
  const [text, setText] = useState('');
  const add = (e: FormEvent): void => {
    e.preventDefault();
    const t = text.trim();
    if (!t) return;
    const join = (key: string): Promise<boolean> => run('Adding it', async () => void (await put({ item: key, plan: m.key })));
    if (KEY.test(t)) void join(t.toUpperCase()).then((ok) => ok && setText(''));
    else if (m.adds) create({ form: 'item', space: m.adds.slice(0, m.adds.indexOf('/')), kind: m.adds, title: t, made: async (key) => void ((await join(key)) && setText('')) });
    else void run('Adding it', async () => Promise.reject(new Error('Type the key of an item: this space has no list to make new work in.')));
  };
  return (
    <form className="oz-add" onSubmit={add}>
      <input autoFocus type="text" value={text} placeholder="A title for new work, or the key of an item" aria-label="Add work" onChange={(e) => setText(e.target.value)} onKeyDown={(e) => e.key === 'Escape' && close()} />
      <button type="submit" className="btn" disabled={!text.trim()}>
        Add
      </button>
      <a className="btn g" href="/orchestrate?tab=work">
        Pick from the list
      </a>
    </form>
  );
}

/* The work, in the order it runs. */

const ORDER: readonly WorkGroup[] = ['you', 'building', 'ready', 'waiting', 'shipped'];

/** What a group is called, and a few words on what happens to it. */
function groupWords(g: WorkGroup, m: PlanPageModel, limit: number | undefined, rows: readonly SprintRow[]): readonly [string, string] {
  const live = m.state === 'running';
  if (g === 'you') return ['Needs you', ''];
  if (g === 'building') return ['Building', live ? '' : 'started before the plan'];
  if (g === 'ready') return live ? ['Next', 'starts when a builder is free'] : ['Ready', limit ? `starts at once, ${limit} at a time` : 'starts at once'];
  if (g === 'waiting') return ['Waiting', 'starts on its own when what it waits on is done'];
  return ['Shipped', rows.every((r) => r.note?.endsWith(' today')) ? 'today' : ''];
}

function Rows({ m, run, busy, limit }: PlanProps) {
  const w = useWrite();
  const started = useStarted();
  const [spot, setSpot] = useState<{ readonly side: 'before' | 'after'; readonly key: string } | null>(null);
  const [waits, setWaits] = useState<string | undefined>(undefined);
  const [asked, setAsked] = useState<StartAnswer | undefined>(undefined);
  const live = m.state === 'running';
  const rows = m.sprint.rows.filter((r) => live || r.group !== 'shipped');
  const place = new Map(rows.map((r) => [r.key, rows.filter((x) => x.group === r.group).indexOf(r) + 1]));
  const start = (key: string): void =>
    void run(`Starting ${key}`, async () => {
      const a = await readStart(key);
      if (!a) return;
      if (!a.can) throw new Error(a.not ?? `${key} cannot start now.`);
      if (a.warnings.length || a.queue) setAsked(a);
      else if (!(await runFix(w, a.go, () => started(key)))) throw new Error(`${key} did not start; try again.`);
    });
  const over = (e: DragEvent<HTMLElement>, key: string): void => {
    if (!m.fills) return;
    e.preventDefault();
    const box = e.currentTarget.getBoundingClientRect();
    setSpot({ side: e.clientY < box.top + box.height / 2 ? 'before' : 'after', key });
  };
  const drop = (e: DragEvent<HTMLElement>): void => {
    const key = e.dataTransfer.getData(TEXT);
    const at = spot;
    setSpot(null);
    if (!key || !at || at.key === key) return;
    e.preventDefault();
    void run('Moving it', async () => void (await put({ item: key, plan: m.key, place: { [at.side]: at.key } })));
  };
  const out = (r: SprintRow): void => void run('Taking it out', async () => { await put({ item: r.key, plan: null }); return { text: `${r.key} is out of ${m.title}.`, undo: async () => void (await put({ item: r.key, plan: m.key })) }; });
  const note = (r: SprintRow): ReactNode => {
    if (r.group === 'waiting' && r.waits?.length)
      return (
        <button type="button" className="m olink" aria-expanded={waits === r.key} title={r.waits.map((x) => `${x.name}${x.title ? ` ${x.title}` : ''}`).join('\n')} onClick={() => setWaits(waits === r.key ? undefined : r.key)}>
          {r.note}
        </button>
      );
    if (r.act === 'start')
      return (
        <span className="m">
          {r.note ? `${r.note} ` : ''}
          <button type="button" className="btn s" disabled={busy !== undefined} onClick={() => start(r.key)}>
            Start
          </button>
        </span>
      );
    if (r.group === 'you')
      return (
        <a className="m you" href={r.url}>
          {r.note}
        </a>
      );
    return <span className="m">{r.note}</span>;
  };
  const line = (r: SprintRow) => (
    <Fragment key={r.key}>
      <div
        className={`row${m.fills && r.group !== 'shipped' ? ' drag' : ''}${spot?.key === r.key ? ` ${spot.side}` : ''}`}
        draggable={m.fills && r.group !== 'shipped'}
        onDragStart={(e) => {
          e.dataTransfer.setData(TEXT, r.key);
          e.dataTransfer.effectAllowed = 'move';
        }}
        onDragOver={(e) => over(e, r.key)}
      >
        <span className="n">{place.get(r.key)}</span>
        <a className="k" href={r.url}>
          {r.key}
        </a>
        <span className="t">
          <a href={r.url}>{r.title}</a>
          {r.carried ? <span className="j">{r.carried}</span> : null}
          {r.holds ? <span className="j">Holds {r.holds.length > 1 ? `${r.holds.slice(0, -1).join(', ')} and ${r.holds.at(-1)}` : r.holds[0]} too: one fix for {r.holds.length === 1 ? 'both' : 'all'}</span> : null}
        </span>
        {note(r)}
        <span className="m el">{typeWord(r.type)}</span>
        <span className="sz" title={r.size}>
          {r.tee}
        </span>
        {m.fills && r.group !== 'shipped' && r.group !== 'building' ? (
          <button type="button" className="oz-out" title={`Take ${r.key} out of the plan`} aria-label={`Take ${r.key} out of the plan`} disabled={busy !== undefined} onClick={() => out(r)}>
            <Icon name="close" size={12} />
          </button>
        ) : null}
      </div>
      {waits === r.key ? <Waits r={r} plan={m.key} state={m.state} fills={m.fills} rows={rows} /> : null}
      {asked?.item === r.key ? <StartAsk a={asked} close={() => setAsked(undefined)} /> : null}
    </Fragment>
  );
  return (
    <div className="orows" onDragLeave={(e) => !e.currentTarget.contains(e.relatedTarget as Node | null) && setSpot(null)} onDrop={drop}>
      {ORDER.map((g) => {
        const of = rows.filter((r) => r.group === g);
        if (!of.length) return null;
        const [name, say] = groupWords(g, m, limit, of);
        return (
          <section key={g} aria-label={name}>
            <h3 className="gh">
              <Dot c={g} />
              {name} {of.length}
              {say ? <span>{say}</span> : null}
            </h3>
            {of.map(line)}
          </section>
        );
      })}
    </div>
  );
}

/** A plan at its own address, the same part with a way back to the rest. */
export function SprintPage({ view }: { readonly view: ViewOf<'plan'> }) {
  const { busy, told, run, hush } = useRuns();
  return (
    <div className="oz one fills">
      <div className="oz-work">
        <PlanCentre m={view} run={run} busy={busy} open={(key) => navigate(`/orchestrate?tab=plans${key ? `&at=${encodeURIComponent(key)}` : ''}`)} />
      </div>
      <Toast told={told} hush={hush} run={run} />
    </div>
  );
}
