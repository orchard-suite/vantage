/**
 * Plans, the first tab of Orchestrate (VAN-3180): the list of plans on the
 * left, by where each stands, the views a plan is made from, and the one in
 * view beside it. First in the list is what is at work now: every builder by
 * the plan that started it, how many are free, and the day of runs.
 */
import { useQuery } from '@tanstack/react-query';
import { Fragment, useMemo, useState, type ReactNode } from 'react';
import type { FloorView } from '../../../hub/src/web/floor-page.ts';
import { NOW, PLAN_GROUP_WORD, PLAN_GROUPS, type PlanGroup, type PlanLine } from '../../../hub/src/web/orchestrate-page-model.ts';
import { ActsContext, useActs } from '../lib/acts.tsx';
import { get, send } from '../lib/api.ts';
import { useHere } from '../lib/router.ts';
import { BuildersToday } from './floor.tsx';
import { count, sizeWord, typeWord } from './orchestrate-model.ts';
import { Dot, Drop, hrefOf, useOz } from './orchestrate-kit.tsx';
import { PlanBatch, ViewGroup } from './orchestrate-views.tsx';
import { PlanCentre } from './plan-centre.tsx';

const NONE: Readonly<Record<PlanGroup, string>> = {
  running: 'Nothing is running',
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
  const { at, of } = p.house;
  return (
    <aside className="side" aria-label="Plans">
      <a className={`sl${p.at === NOW ? ' on' : ''}`} href={hrefOf(p, { at: NOW })} {...(p.at === NOW ? { 'aria-current': 'page' as const } : {})}>
        <b>
          At work now<i>{of === undefined ? at : `${at} of ${of}`}</i>
        </b>
        <small>Every builder, and today's runs</small>
      </a>
      {PLAN_GROUPS.map((g) => {
        const list = p.plans.filter((x) => x.group === g);
        return (
          <Fragment key={g}>
            {g === 'finished' ? <ViewGroup /> : null}
            <section>
              <h3>{PLAN_GROUP_WORD[g]}</h3>
              {list.length ? list.map((x) => <PlanOf key={x.key} x={x} on={x.key === p.at} href={hrefOf(p, { at: x.key })} />) : <div className="none">{NONE[g]}</div>}
            </section>
          </Fragment>
        );
      })}
    </aside>
  );
}

function PlanOf({ x, on, href }: { readonly x: PlanLine; readonly on: boolean; readonly href: string }) {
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
          <small>{x.you ? `${x.you} need${x.you === 1 ? 's' : ''} you` : x.building ? `${count(x.building, 'builder')} at work` : 'Nobody is building'}</small>
          <span className="bar" aria-hidden="true">
            <i style={{ width: share(x.shipped), background: 'var(--group-shipped)' }} />
            <i style={{ width: share(x.building), background: 'var(--group-building)' }} />
            <i style={{ width: share(x.you), background: 'var(--group-you)' }} />
          </span>
        </>
      ) : x.says ? (
        <small {...(x.asks ? { className: 'you' } : {})}>{x.says}</small>
      ) : null}
    </a>
  );
}

/* At work now. */

function NowTab() {
  const { p } = useOz();
  const { at, of } = p.house;
  const drawn = (p.now ?? []).reduce((t, g) => t + g.rows.filter((r) => !r.waits).length, 0);
  const free = of === undefined ? 0 : Math.max(0, of - at);
  const ready = p.plans.some((x) => x.group === 'ready' && x.open);
  return (
    <>
      <div className="ph">
        <div className="r">
          <h2>{of === undefined ? `${count(at, 'builder')} ${at === 1 ? 'is' : 'are'} at work` : `${at} of ${of} builders ${at === 1 ? 'is' : 'are'} at work`}</h2>
          <Limit />
        </div>
      </div>
      {p.now?.map((g) => (
        <section key={g.plan?.key ?? 'none'}>
          <h3 className="gh">
            <Dot c="building" />
            {g.plan ? <a href={hrefOf(p, { at: g.plan.key })}>{g.plan.title}</a> : 'Walk-ins'} {g.rows.length + (g.more ?? 0)}
          </h3>
          {g.rows.map((r, i) => (
            <div className="row" key={r.key}>
              <span className="n">{i + 1}</span>
              <a className="k" href={r.href}>
                {r.key}
              </a>
              <span className="t">
                <a href={r.href}>{r.title}</a>
                {r.by ? <span className="j">Started by {r.by}</span> : null}
              </span>
              <span className={r.next ? 'm nxt' : 'm'}>{r.says}</span>
              <span className="m el">{typeWord(r.type)}</span>
              <span className="sz" title={sizeWord(r.size)}>
                {r.size}
              </span>
            </div>
          ))}
          {g.more ? <p className="none pad">{g.more} more started and waiting.</p> : null}
        </section>
      ))}
      {p.now && at > drawn ? <p className="none pad">{at - drawn} more at work that you may not see.</p> : null}
      {free ? (
        <h3 className="gh">
          {free} free<span>{ready ? 'Start a plan to use them.' : 'Nothing is ready to start. Fill a plan to use them.'}</span>
        </h3>
      ) : null}
      <Day />
    </>
  );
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

/** Every run of the day for this page's address, as a lane with its acts. */
function Day() {
  const here = new URL(useHere(), 'http://hub');
  const q = new URLSearchParams({ at: here.pathname });
  for (const k of DAY_WORDS) {
    const v = here.searchParams.get(k);
    if (v) q.set(k, v);
  }
  const url = `/orchestrate/today?${q}`;
  const today = useQuery({ queryKey: ['builders-today', url], queryFn: ({ signal }) => get<FloorView>(url, signal), staleTime: 30_000, refetchInterval: 60_000 });
  // An act on the day reads the day again too, beside the page it sits on.
  const acts = useActs();
  const { refetch } = today;
  const both = useMemo(() => ({ ...acts, refresh: async () => void (await Promise.all([acts.refresh(), refetch()])) }), [acts, refetch]);
  return (
    <section className="oz-day" aria-label="Today's runs">
      <h3 className="gh">Today's runs</h3>
      {today.data ? (
        <ActsContext.Provider value={both}>
          <BuildersToday m={today.data} />
        </ActsContext.Provider>
      ) : <p className="none pad">{today.error ? 'The day could not be read. Open the page again.' : 'Reading the day…'}</p>}
    </section>
  );
}
