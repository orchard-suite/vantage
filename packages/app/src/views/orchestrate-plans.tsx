/**
 * Plans, the first tab of Orchestrate (VAN-3180): the list of plans on the
 * left, by where each stands, the views a plan is made from, and the one in
 * view beside it. First in the list is what is at work now: every builder by
 * the plan its work is in, how many are free, the started work that needs
 * the reader or waits, and the day of runs.
 */
import { useQuery } from '@tanstack/react-query';
import { Fragment, useMemo, useState, type ReactNode } from 'react';
import type { FloorView } from '../../../hub/src/web/floor-page.ts';
import { NOW, PLAN_GROUP_WORD, PLAN_GROUPS, type AtWorkNow, type AtWorkRow, type PlanGroup, type PlanLine } from '../../../hub/src/web/orchestrate-page-model.ts';
import { ActsContext, useActs } from '../lib/acts.tsx';
import { get, send } from '../lib/api.ts';
import { useHere } from '../lib/router.ts';
import { BuildersToday, RunPeek } from './floor.tsx';
import { DeskPeek, usePeek } from './desk-peek.tsx';
import { count, sizeWord, typeWord } from './orchestrate-model.ts';
import { EpicRow, FreeRow, freeWords } from './free-line.tsx';
import { Dot, Drop, hrefOf, useOz } from './orchestrate-kit.tsx';
import { PlanBatch, ViewGroup } from './orchestrate-views.tsx';
import { PlanCentre } from './plan-centre.tsx';
import { GuideMark } from '../frame/guide-dock.tsx';

const NONE: Readonly<Record<PlanGroup, string>> = {
  running: 'No plan is running',
  ready: 'Nothing. New plan fills one.',
  finished: 'Nothing yet',
  aside: 'Nothing. A plan you put away keeps its work and comes back in one press.',
};

export function PlansTab() {
  const { p, run, busy, go } = useOz();
  const u = new URL(useHere(), 'http://hub');
  const line = p.plans.find((x) => x.key === p.at);
  return (
    // On a phone the list and the plan take turns: the list first, and a press opens the plan.
    <div className={`oz-two${u.searchParams.has('at') ? ' in' : ''}`}>
      <List />
      <div className="oz-work">
        {p.at === NOW ? (
          <NowTab />
        ) : p.batch ? (
          <PlanBatch key={p.batch.at} b={p.batch} />
        ) : p.plan ? (
          <PlanCentre key={p.plan.key} m={p.plan} run={run} busy={busy} limit={p.house.of} open={(key) => go({ at: key })} />
        ) : (
          <div className="ph">
            <h2>{line?.title ?? p.views.find((x) => x.at === p.at)?.name ?? 'Opening the plan'}</h2>
            <p>Reading its work…</p>
          </div>
        )}
      </div>
    </div>
  );
}

function List() {
  const { p } = useOz();
  const { at, of, you } = p.house;
  return (
    <aside className="side" aria-label="Plans">
      <a className={`sl${p.at === NOW ? ' on' : ''}`} href={hrefOf(p, { at: NOW })} {...(p.at === NOW ? { 'aria-current': 'page' as const } : {})}>
        <b>
          At work now<i>{of === undefined ? at : `${at} of ${of}`}</i>
        </b>
        <small>{you ? <NeedYou n={you} /> : "Every builder, and today's runs"}</small>
      </a>
      <FreeBuilders />
      {PLAN_GROUPS.map((g) => {
        const list = p.plans.filter((x) => x.group === g);
        return (
          <Fragment key={g}>
            {g === 'finished' ? <ViewGroup /> : null}
            <section>
              <h3>{PLAN_GROUP_WORD[g]}</h3>
              {list.length ? list.map((x) => <PlanOf key={x.key} x={x} place={g === 'ready' && p.lanes.length > 1 ? p.lanes.find((l) => l.id === x.lane)?.name : undefined} on={x.key === p.at} href={hrefOf(p, { at: x.key })} />) : <div className="none">{NONE[g]}</div>}
            </section>
          </Fragment>
        );
      })}
    </aside>
  );
}

const NeedYou = ({ n }: { readonly n: number }) => <span className="needs">{`${n} need${n === 1 ? 's' : ''} you`}</span>;

/** A plan as a line; `place` tells apart plans of several programs that share a name. */
function PlanOf({ x, place, on, href }: { readonly x: PlanLine; readonly place: string | undefined; readonly on: boolean; readonly href: string }) {
  const live = x.group === 'running';
  const share = (n: number): string => `${(100 * n) / (x.items || 1)}%`;
  return (
    <a className={`sl${on ? ' on' : ''}`} href={href} {...(on ? { 'aria-current': 'page' as const } : {})}>
      <b>
        <span>{x.title}</span>
        <i>{live ? `${x.shipped} of ${x.items}` : x.group === 'finished' ? x.items : x.open}</i>
      </b>
      {live ? (
        <>
          <small>
            {x.working ? `${x.working} at work` : x.you ? null : 'Nobody is building'}
            {x.working && x.you ? ', ' : null}
            {x.you ? <NeedYou n={x.you} /> : null}
          </small>
          <span className="bar" aria-hidden="true">
            <i style={{ width: share(x.shipped), background: 'var(--group-shipped)' }} />
            <i style={{ width: share(x.building), background: 'var(--group-building)' }} />
            <i style={{ width: share(x.you), background: 'var(--group-you)' }} />
          </span>
        </>
      ) : x.says || place ? (
        <small {...(x.asks ? { className: 'you' } : {})}>{[place, x.says].filter(Boolean).join('. ')}</small>
      ) : null}
    </a>
  );
}

/* At work now. */

function NowTab() {
  const { p } = useOz();
  const { today, acts, day } = useToday();
  // One panel for the page: a question's agent, or a run of the day.
  const [peek, setPeek] = usePeek(day);
  const { at, of } = p.house;
  const drawn = (p.now?.at ?? []).reduce((t, g) => t + g.rows.length, 0);
  return (
    <>
      <div className="ph">
        <div className="r">
          <h2>{of === undefined ? `${count(at, 'builder')} ${at === 1 ? 'is' : 'are'} at work` : `${at} of ${of} builders ${at === 1 ? 'is' : 'are'} at work`}</h2>
          <GuideMark at="start-work#at-work-now" />
          <Limit />
        </div>
      </div>
      <FreeBuilders />
      {p.now?.at.map((g) => (
        <section key={g.plan?.key ?? 'none'}>
          <h3 className="gh">
            <Dot c="building" />
            {g.plan ? <a href={hrefOf(p, { at: g.plan.key })}>{g.plan.title}</a> : 'Walk-ins'} {g.rows.length}
            <span>{g.plan ? 'Plan' : 'Started outside a plan'}</span>
          </h3>
          <Lines rows={g.rows} />
        </section>
      ))}
      {p.now && at > drawn ? <p className="none pad">{at - drawn} more at work that you may not see.</p> : null}
      {p.now ? <StoppedWork now={p.now} onAnswer={setPeek} /> : null}
      <ActsContext.Provider value={acts}>
        <Day today={today} onRun={setPeek} />
        {!peek ? null : peek.startsWith('/runs/') ? <RunPeek href={peek} m={today.data} onClose={() => setPeek(undefined)} /> : <DeskPeek href={peek} onClose={() => setPeek(undefined)} label="The question, beside the page" title="The question" open="Open item" />}
      </ActsContext.Provider>
    </>
  );
}

/** Builders with nothing to do, and what is first for them: the first plan that is ready, and the epic in no plan. It leads At work now, and on a phone the list too, where At work now is a press away. */
function FreeBuilders() {
  const { p } = useOz();
  const { at, of } = p.house;
  const free = of === undefined ? undefined : Math.max(0, of - at);
  const ready = p.plans.filter((x) => x.group === 'ready' && x.open);
  const epic = p.now?.epic;
  if (free === 0 || (free === undefined && !ready.length && !epic)) return null;
  const [first] = ready;
  return (
    <section className="fbl" aria-label="Free builders">
      <FreeRow
        head={[free ? freeWords(free) : '', ready.length ? `${count(ready.length, 'plan')} ${ready.length === 1 ? 'is' : 'are'} ready.` : 'No plan is ready.'].filter(Boolean).join(' ')}
        says={first ? `First in line: ${first.title}, ${count(first.open, 'item')}.` : `${epic ? 'Start the epic below, or fill' : 'Nothing is ready to start. Fill'} a plan${free ? ` to use ${free === 1 ? 'it' : 'them'}` : ''}.`}
      >
        {first ? (
          <a className="btn s" href={hrefOf(p, { at: first.key })}>
            Open
          </a>
        ) : null}
      </FreeRow>
      {epic ? <EpicRow e={epic} head="Not in a plan yet" bare /> : null}
    </section>
  );
}

/** Started work no builder is at: what needs the reader, then what waits on anything else. */
function StoppedWork({ now: { you, waiting }, onAnswer }: { readonly now: AtWorkNow; readonly onAnswer: (href: string) => void }) {
  const { p } = useOz();
  const yours = you.rows.length + (you.more ?? 0);
  const others = waiting.rows.length + (waiting.more ?? 0) + waiting.plans.reduce((t, x) => t + x.n, 0);
  const none = (n: number): string => `No builder is on ${n === 1 ? 'it' : 'them'}.`;
  return (
    <>
      {yours ? (
        <section>
          <h3 className="gh">
            <Dot c="you" />
            <b>Needs you {yours}</b>
            <span>
              Stopped until you {you.rows.every((r) => r.asks) ? 'answer' : 'act'}. {none(yours)}
            </span>
          </h3>
          <Lines rows={you.rows} onAnswer={onAnswer} />
          {you.more ? <p className="none pad">{you.more} more need you.</p> : null}
        </section>
      ) : null}
      {others ? (
        <section>
          <h3 className="gh">
            <Dot c="waiting" />
            <b>Waiting {others}</b>
            <span>{waiting.rows.every((r) => r.next) ? (others === 1 ? 'Starts by itself' : 'Each starts by itself') : none(others)}</span>
          </h3>
          <Lines rows={waiting.rows} />
          {waiting.more ? <p className="none pad">{waiting.more} more started and waiting.</p> : null}
          {waiting.plans.map((x) => (
            <p key={x.key} className="none pad">
              {x.n} {waiting.rows.length ? 'more ' : ''}
              {x.n === 1 ? 'waits' : 'wait'} in{' '}
              <a className="olink" href={hrefOf(p, { at: x.key })}>
                {x.title}
              </a>
              .
            </p>
          ))}
        </section>
      ) : null}
    </>
  );
}

/** Started work, a row each. `onAnswer` opens a question beside the page: in the panel of the agent that asked it, else on its item. */
function Lines({ rows, onAnswer }: { readonly rows: readonly AtWorkRow[]; readonly onAnswer?: (href: string) => void }) {
  return rows.map((r, i) => (
    <div className="row" key={r.key}>
      <span className="n">{i + 1}</span>
      <a className="k" href={r.href}>
        {r.key}
      </a>
      <span className="t">
        <a href={r.href}>{r.title}</a>
        {r.asks ? <span className="j">Asks: {r.asks}</span> : null}
        {r.plan ? <span className="j">In {r.plan}</span> : r.by ? <span className="j">Started by {r.by}</span> : null}
      </span>
      <span className={`m${r.next ? ' nxt' : ''}${onAnswer ? ' you act' : ''}`}>
        {r.says}
        {r.asks && onAnswer ? (
          <button type="button" className="btn s" aria-label={`Answer ${r.key}`} onClick={() => onAnswer(r.run ?? r.href)}>
            Answer
          </button>
        ) : null}
      </span>
      <span className="m el">{typeWord(r.type)}</span>
      <span className="sz" title={sizeWord(r.size)}>
        {r.size}
      </span>
    </div>
  ));
}

/** How many builders the house runs at once, changed in place. */
function Limit() {
  const { p, run } = useOz();
  const [n, setN] = useState(String(p.house.of ?? ''));
  const scope = p.top?.id;
  if (!scope) return null;
  const save = async (): Promise<string> => {
    const { steering } = await get<{ steering: { scopes?: Record<string, Record<string, unknown>> } }>('/api/v1/steering');
    const { builders: _was, ...rules } = steering.scopes?.[scope] ?? {};
    await send('PUT', '/api/v1/steering', { text: JSON.stringify({ ...steering, scopes: { ...steering.scopes, [scope]: n ? { ...rules, builders: Number(n) } : rules } }) });
    return n ? `${count(Number(n), 'builder')} may work at once.` : 'There is no limit on builders now.';
  };
  return (
    <Drop label="Change the limit" chevron={false} right>
      {(close): ReactNode => (
        <form
          className="oz-ask"
          onSubmit={(e) => {
            e.preventDefault();
            close();
            void run('Changing the limit', save);
          }}
        >
          <label>
            Builders at once
            <input className="oz-find" type="number" min={1} max={1000} step={1} value={n} placeholder="No limit" onChange={(e) => setN(e.target.value)} />
          </label>
          <button type="submit" className="btn p">
            Save
          </button>
        </form>
      )}
    </Drop>
  );
}

const DAY_WORDS = ['owner', 'scope', 'space', 'group', 'day', 'mode'] as const;

/** The day's runs for this page's address, and acts that read the day again beside the page it sits on. */
function useToday() {
  const here = new URL(useHere(), 'http://hub');
  const q = new URLSearchParams({ at: here.pathname });
  for (const k of DAY_WORDS) {
    const v = here.searchParams.get(k);
    if (v) q.set(k, v);
  }
  const url = `/orchestrate/today?${q}`;
  const today = useQuery({ queryKey: ['builders-today', url], queryFn: ({ signal }) => get<FloorView>(url, signal), staleTime: 30_000, refetchInterval: 60_000 });
  const acts = useActs();
  const { refetch } = today;
  const both = useMemo(() => ({ ...acts, refresh: async () => void (await Promise.all([acts.refresh(), refetch()])) }), [acts, refetch]);
  return { today, acts: both, day: q.get('day') ?? '' };
}

/** Every run of the day, as a lane with its acts. */
function Day({ today, onRun }: { readonly today: ReturnType<typeof useToday>['today']; readonly onRun: (href: string) => void }) {
  return (
    <section className="oz-day" aria-label="Today's runs">
      <h3 className="gh">Today's runs</h3>
      {today.data ? <BuildersToday m={today.data} onRun={onRun} /> : <p className="none pad">{today.error ? 'The day could not be read. Open the page again.' : 'Reading the day…'}</p>}
    </section>
  );
}
