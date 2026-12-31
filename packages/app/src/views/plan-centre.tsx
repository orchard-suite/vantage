/**
 * A plan, read from top to foot (VAN-3180, VAN-3211): its name and what it
 * is for, how much of it can start and how long it takes, then its work in
 * the order it runs. A draft is filled, reordered, and started here; a
 * running plan shows what is building and what needs its reader; a finished
 * one is its review (plan-review.tsx). Orchestrate's Plans tab and a plan's own page draw
 * this one part.
 */
import { Fragment, useState, type DragEvent, type ReactNode } from 'react';
import type { WorkGroup } from '../../../hub/src/web/sprint-page.ts';
import type { PlanPageModel } from '../../../hub/src/web/plan-page.ts';
import type { SprintRow } from '../../../hub/src/web/sprint-page.ts';
import type { StartAnswer } from '../../../hub/src/tracking/start.ts';
import type { ViewOf } from '../../../hub/src/web/views.ts';
import { startedWords, startWords } from '../../../hub/src/web/start-words.ts';
import { navigate } from '../lib/router.ts';
import { readStart, useStarted } from '../lib/started.ts';
import { useWrite } from '../lib/write.ts';
import { mentionSource } from '../chat/composer/menu-items.ts';
import { AskChief } from '../frame/ask-chief.tsx';
import { Icon } from '../kit/icon.tsx';
import { count, hours, typeWord } from './orchestrate-model.ts';
import { Dot, Drop, put, Toast, useRuns } from './orchestrate-kit.tsx';
import { Checking, Refresh } from './orchestrate-refresh.tsx';
import { readAgain, stopCheck } from './plan-check.ts';
import { asksFirst, runFix, StartAsk } from './start-ask.tsx';
import { ChartsFold } from './sprint-charts.tsx';
import { bringBack, More, moveTo, stopPlan, type PlanProps } from './plan-more.tsx';
import { PlanReview } from './plan-review.tsx';
import { About, AddWork, Rename } from './plan-edit.tsx';
import { Waits } from './plan-waits.tsx';
import { GuideMark } from '../frame/guide-dock.tsx';

const TEXT = 'text/x-item';

/** A plan that closed draws its review, whole: what it did, and what to do next. */
export function PlanCentre(o: PlanProps) {
  return o.m.review ? <PlanReview {...o} r={o.m.review} /> : <Centre {...o} />;
}

function Centre(o: PlanProps) {
  const { m } = o;
  const [adding, setAdding] = useState(false);
  const rows = m.sprint.rows;
  const open = rows.filter((r) => r.group !== 'shipped');
  const empty = !open.length && m.state !== 'running';
  const fills = m.fills && !m.locked;
  return (
    <>
      <Head {...o} total={open.length} adding={adding} setAdding={setAdding} />
      {m.locked && m.refresh?.state !== 'reading' ? <Checking m={m} run={o.run} busy={o.busy} head={m.locked} says="Nothing here can start or change until it ends. You can leave this page." /> : <Refresh m={m} run={o.run} busy={o.busy} />}
      {fills && (adding || empty) ? <AddWork m={m} run={o.run} close={() => setAdding(false)} /> : null}
      {empty ? (
        <p className="oz-empty">{rows.length ? 'Everything in it has shipped.' : 'Nothing is in it yet. Pick work on the Work tab, or type a title or a key above.'}</p>
      ) : (
        <>
          {m.state === 'running' && m.charts ? <ChartsFold c={m.charts} /> : null}
          <Rows {...o} />
        </>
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
  // Work whose start waits for a yes, or that its reader only reads, is said on the button and after the press.
  const partly = m.starting.asks + m.starting.not > 0;
  const none = partly && !(m.starting.mine + m.starting.asks);
  const ran = (what: string): string => (partly ? `${what} ${startedWords(m.starting)}` : what);
  const start = (): void => void run('Starting the plan', async () => { await moveTo(m.key, 'running'); return { text: ran(`${m.title} is running.`) }; });
  const stopAndStart = (): void => void run('Stopping the check', async () => { await stopCheck(m.key); await moveTo(m.key, 'running'); return { text: ran(`The check stopped, and ${m.title} is running.`) }; });
  // A plan nobody has checked since its newest work joined leads with Refresh; one that was leads with Start. Changes that wait on the person are its lead.
  const drafted = m.state === 'draft' && may('run');
  const fresh = m.checked !== undefined && !m.checked.joined;
  const leads = fresh && m.refresh?.state !== 'ready';
  const starts = (
    <button type="button" className={`btn${leads ? ' p' : ''}`} disabled={busy !== undefined || !total || none} onClick={start}>
      {partly && !none ? startWords(m.starting) : leads ? `Start ${none ? 0 : total}` : 'Start anyway'}
    </button>
  );
  return (
    <div className="ph">
      <div className="r">
        {edit === 'name' ? <Rename m={m} run={run} close={() => setEdit(undefined)} /> : <h2>{m.title}</h2>}
        <AskChief className="btn" ask={`About the plan ${mentionSource(m.key)}:`} says="Say what to change in this plan, and your chief of staff changes it." />
        {m.fills ? (
          <button type="button" className="btn" aria-expanded={adding && !m.locked} disabled={m.locked !== undefined} onClick={() => setAdding(!adding)}>
            Add work
          </button>
        ) : null}
        {m.locked ? (
          drafted ? (
            <button type="button" className="btn" disabled={busy !== undefined || !total} onClick={stopAndStart}>
              Stop and start
            </button>
          ) : null
        ) : (
          <>
            {drafted && !leads ? starts : null}
            {m.refreshes && m.refresh?.state !== 'ready' ? (
              <button type="button" className={`btn${drafted && !fresh ? ' p' : ''}`} title="An agent reads every item, looks for the causes behind them, and says what to change" disabled={busy !== undefined} onClick={() => void run('Starting to read', async () => void (await readAgain(m.key)))}>
                Refresh
              </button>
            ) : null}
            {drafted && leads ? starts : null}
          </>
        )}
        {live && s.head.stopped ? (
          <button type="button" className="btn p" disabled={busy !== undefined || none} onClick={() => void run('Starting it again', async () => { await put({ item: m.key, start: true }); return partly ? startedWords(m.starting) : undefined; })}>
            {partly && !none ? startWords(m.starting) : 'Start again'}
          </button>
        ) : null}
        {live && !s.head.stopped && may('stop') ? <Stop m={m} run={run} busy={busy} /> : null}
        {m.state === 'aside' && may('back') ? (
          <button type="button" className="btn p" disabled={busy !== undefined} onClick={() => bringBack(m, run)}>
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
      ) : m.locked ? (
        <div className="facts">
          <span>
            <Icon name="lock" size={13} className="lk" /> <b>Locked</b> until the {m.refresh?.state === 'reading' ? 'check' : 'agent'} ends
          </span>
        </div>
      ) : total ? (
        <div className="facts">
          <span>
            <b>{m.open.now}</b> can start now
          </span>
          {m.open.waits ? (
            <span>
              <b>{m.open.waits}</b> {m.open.waits === 1 ? 'waits' : 'wait'} on others in it
            </span>
          ) : null}
          {m.open.outside ? (
            <span>
              <b>{m.open.outside}</b> {m.open.outside === 1 ? 'waits' : 'wait'} on work outside it
            </span>
          ) : null}
          <NotMine s={m.starting} />
          {m.agent.minutes ? (
            <span>
              About <b>{hours(m.agent.minutes)}</b> of agent work{m.agent.unmeasured ? `, with ${m.agent.unmeasured} not measured` : ''}
            </span>
          ) : null}
          <span>
            {m.checked ? m.checked.says === 'just now' ? <>Checked <b>just now</b></> : <>Last checked <b>{m.checked.says}</b></> : 'Never checked'}
            {m.checked?.shipped ? `. ${m.checked.shipped} ${m.checked.shipped === 1 ? 'has' : 'have'} shipped since` : ''}
            {m.checked?.joined ? `. ${m.checked.joined} joined since` : ''}
            {drafted && !fresh && m.refresh?.state !== 'ready' ? '. Refresh it before you start.' : ''}
            {m.refreshes && m.refresh?.state !== 'ready' ? <> <GuideMark at="plans#refresh" /></> : null}
          </span>
        </div>
      ) : null}
    </div>
  );
}

/** The work a press on Start does not start for its reader: whose yes it waits for, and what they only read. */
function NotMine({ s }: { readonly s: PlanPageModel['starting'] }) {
  return (
    <>
      {s.asks ? (
        <span>
          <b>{s.asks}</b> {s.asks === 1 ? 'needs' : 'need'} a yes from {s.who.join(', and from ')}
        </span>
      ) : null}
      {s.not ? (
        <span>
          <b>{s.not}</b> {s.not === 1 ? 'is' : 'are'} in a space you only read, so {s.not === 1 ? 'it does' : 'they do'} not start
        </span>
      ) : null}
    </>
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

/* The work, in the order it runs. */

const ORDER: readonly WorkGroup[] = ['you', 'building', 'ready', 'waiting', 'shipped'];

/** What a group is called, and a few words on what happens to it. */
function groupWords(g: WorkGroup, m: PlanPageModel, limit: number | undefined, rows: readonly SprintRow[]): readonly [string, string] {
  const live = m.state === 'running';
  if (g === 'you') return ['Needs you', ''];
  if (g === 'building') return ['Building', live ? '' : 'started before the plan'];
  if (m.locked && (g === 'ready' || g === 'waiting')) return [g === 'ready' ? (live ? 'Next' : 'Ready') : 'Waiting', `locked while the ${m.refresh?.state === 'reading' ? 'check' : 'agent'} runs`];
  // One the reader may not start says whose yes it needs on its own row, so the group claims nothing for it.
  if (g === 'ready' && !live && rows.some((r) => r.yes || r.no)) return ['Ready', 'waits on nothing in the plan'];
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
  const fills = m.fills && !m.locked;
  const rows = m.sprint.rows.filter((r) => live || r.group !== 'shipped');
  const place = new Map(rows.map((r) => [r.key, rows.filter((x) => x.group === r.group).indexOf(r) + 1]));
  const start = (key: string): void =>
    void run(`Starting ${key}`, async () => {
      const a = await readStart(key);
      if (!a) return;
      if (!a.can) throw new Error(a.not ?? `${key} cannot start now.`);
      if (asksFirst(a)) setAsked(a);
      else if (!(await runFix(w, a.go, () => started(key)))) throw new Error(`${key} did not start; try again.`);
    });
  const over = (e: DragEvent<HTMLElement>, key: string): void => {
    if (!fills) return;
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
  const held = (r: SprintRow): boolean => m.locked !== undefined && (r.group === 'ready' || r.group === 'waiting');
  const note = (r: SprintRow): ReactNode => {
    if (held(r)) return <span className="m"><Icon name="lock" size={13} className="lk" /></span>;
    if (r.group === 'waiting' && r.waits?.length)
      return (
        <button type="button" className="m olink" aria-expanded={waits === r.key} title={r.waits.map((x) => `${x.name}${x.title ? ` ${x.title}` : ''}`).join('\n')} onClick={() => setWaits(waits === r.key ? undefined : r.key)}>
          {r.note}
        </button>
      );
    if (r.act === 'start' && !r.no)
      return (
        <span className="m">
          {r.note ? `${r.note} ` : ''}
          <button type="button" className="btn s" aria-expanded={asked?.item === r.key} disabled={busy !== undefined} onClick={() => (asked?.item === r.key ? setAsked(undefined) : start(r.key))}>
            {asked?.item === r.key ? 'Cancel' : r.yes ? 'Ask to start' : 'Start'}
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
        className={`row${fills && r.group !== 'shipped' ? ' drag' : ''}${spot?.key === r.key ? ` ${spot.side}` : ''}`}
        draggable={fills && r.group !== 'shipped'}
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
        {fills && r.group !== 'shipped' && r.group !== 'building' ? (
          <button type="button" className="oz-out" title={`Take ${r.key} out of the plan`} aria-label={`Take ${r.key} out of the plan`} disabled={busy !== undefined} onClick={() => out(r)}>
            <Icon name="close" size={12} />
          </button>
        ) : null}
      </div>
      {waits === r.key ? <Waits r={r} plan={m.key} state={m.state} fills={fills} rows={rows} /> : null}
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
