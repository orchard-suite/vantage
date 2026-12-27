/**
 * Orchestrate's two other looks (VAN-3180, VAN-3166, VAN-3172): Builders,
 * each program's builder slots with what each runs now and next, its free
 * slot, and its two limits, over the day of runs (Builders' Today, VAN-5059
 * point 4); and Timeline, each epic as a bar of the agent time it likely
 * takes if it started now. Both keep the zoom in view.
 */
import { useQuery } from '@tanstack/react-query';
import type { ScheduleCard, ScheduleProgram } from '@vantage/layout';
import type { FloorView } from '../../../hub/src/web/floor-page.ts';
import { get } from '../lib/api.ts';
import { BuildersToday } from './floor.tsx';
import { cardGroup, manned, startingWords, type Group } from '@vantage/layout/groups';
import { byLineup, epicsIn, minutesText, nameOf, sprintCards, type Board } from './orchestrate-model.ts';
import { StartBtn } from './orchestrate-acts.tsx';

const color = (g: Group): string => `var(--group-${g})`;

function Card({ b, c, next }: { readonly b: Board; readonly c: ScheduleCard; readonly next?: boolean }) {
  const g = cardGroup(c, b.yours);
  const sub = c.live ? (c.live.stuck ? `quiet ${minutesText(c.live.quiet)}, past its size` : `likely ${minutesText(Math.max(0, c.end - c.start))}`) : c.starting?.step === 'opening' ? 'starting' : c.starting ? startingWords(c.starting).replace(/^./, (x) => x.toLowerCase()) : c.held ? 'taken, nobody at work now' : g === 'waiting' && c.waitsOn[0] ? `after ${nameOf(b, c.waitsOn[0])}` : g === 'you' ? 'waits on you' : next ? 'next' : '';
  return (
    <a className="oz-card" style={{ '--c': color(g) } as React.CSSProperties} href={c.url ?? '#'}>
      {c.short ?? c.title}
      {sub ? <small>{sub}</small> : null}
    </a>
  );
}

/** The two limits of a program, as now of most. */
function Lims({ p }: { readonly p: ScheduleProgram }) {
  const planned = p.lanes.filter((l) => l.kind === 'started' && manned(l)).length;
  const walk = p.lanes.filter((l) => l.kind === 'walk-in' && manned(l)).length;
  return (
    <span className="oz-lims">
      {p.cap !== undefined ? (
        <span>
          Sprint work{' '}
          <b>
            {planned} of {p.cap}
          </b>
        </span>
      ) : null}
      {p.walkins !== undefined ? (
        <span>
          One item at a time{' '}
          <b>
            {walk} of {p.walkins}
          </b>
        </span>
      ) : null}
    </span>
  );
}

function Lanes({ b, p, only }: { readonly b: Board; readonly p: ScheduleProgram; readonly only?: ReadonlySet<string> }) {
  const lanes = p.lanes.filter((l) => l.kind === 'free' || !only || l.cards.some((k) => only.has(k)));
  const ready = p.order.map((k) => p.cards[k]).find((c): c is ScheduleCard => !!c && !c.live && !c.held && !c.starting && cardGroup(c, b.yours) === 'ready' && (!only || only.has(c.key)));
  return (
    <>
      {lanes.map((l) =>
        l.kind === 'free' ? (
          <div className="oz-lane free" key={l.id}>
            <span className="who">Free slot</span>
            <span className="ds" />
            <span className="cards">
              {l.held ?? 'Room for one more builder. Press it to start the next ready item.'}
              {ready && !l.held ? <StartBtn item={ready.key} label={`Start ${ready.short ?? ready.title}`} /> : null}
            </span>
          </div>
        ) : (
          <div className="oz-lane" key={l.id}>
            <span className="who">{l.builder?.name ?? (l.starting ? startingWords(l.starting) : l.title)}</span>
            <span className="ds">{l.done.length} today</span>
            <span className="cards">
              {l.cards
                .slice(0, 2)
                .map((k) => p.cards[k])
                .filter((c): c is ScheduleCard => !!c)
                .map((c, i) => (
                  <Card key={c.key} b={b} c={c} next={i > 0} />
                ))}
            </span>
          </div>
        ),
      )}
    </>
  );
}

export function BuildersLook({ b }: { readonly b: Board }) {
  const m = b.m;
  const house = m.house.of !== undefined ? `, of ${m.house.of} the house allows` : '';
  const progs = b.programs.filter((p) => !m.lane || p.id === m.lane);
  if (m.zoom === 'sprint' && m.sprint) {
    const s = m.sprints.find((x) => x.key === m.sprint);
    const only = new Set(sprintCards(b, m.sprint).map((c) => c.key));
    const p = progs.find((x) => x.lanes.some((l) => l.cards.some((k) => only.has(k)))) ?? progs[0];
    const busy = p ? p.lanes.filter((l) => manned(l) && l.cards.some((k) => only.has(k))).length : 0;
    return (
      <section className="oz-grp" style={{ '--c': color('building') } as React.CSSProperties}>
        <h3>
          {s?.title ?? m.sprint} <span className="kc">{busy} builder{busy === 1 ? '' : 's'}</span>
          <span className="sp" />
          {p ? <Lims p={p} /> : null}
        </h3>
        {p ? <Lanes b={b} p={p} only={only} /> : <div className="none">No builder works this sprint.</div>}
      </section>
    );
  }
  const live = progs.filter((p) => p.lanes.some(manned));
  if (!live.length)
    return (
      <section className="oz-grp" style={{ '--c': 'var(--ink2)' } as React.CSSProperties}>
        <h3>
          Builders{' '}
          <span className="kc">
            {m.house.at} at work{house}
          </span>
        </h3>
        {progs
          .filter((p) => p.streams.length || p.open)
          .map((p) => (
            <div className="oz-lane" key={p.id}>
              <span className="who">{p.name}</span>
              <span className="ds">{p.lanes.reduce((n, l) => n + l.done.length, 0) + p.shipped.length} today</span>
              <span className="cards faint">No builder. Folded to one row.</span>
            </div>
          ))}
      </section>
    );
  const more = m.house.of !== undefined ? Math.max(0, m.house.of - m.house.at) : undefined;
  return (
    <>
      {progs.map((p) => {
        const busy = p.lanes.filter(manned).length;
        return (
          <section key={p.id} className="oz-grp" style={{ '--c': 'var(--ink2)' } as React.CSSProperties}>
            <h3>
              {p.name}{' '}
              <span className="kc">
                {busy ? `${busy} builder${busy === 1 ? '' : 's'}${more !== undefined ? `, ${more} more the house allows` : ''}` : 'no builder'}
              </span>
              <span className="sp" />
              {busy ? <Lims p={p} /> : null}
            </h3>
            {busy ? <Lanes b={b} p={p} /> : null}
          </section>
        );
      })}
    </>
  );
}

/** The day's own words in the page's address, which Builders' Today reads. */
const DAY_WORDS = ['owner', 'scope', 'space', 'group', 'day', 'mode'] as const;

/** Every run of the day for this page's address, as a lane with its acts, under the builders' slots. */
export function BuildersDay() {
  const here = new URL(location.href);
  const q = new URLSearchParams({ at: here.pathname });
  for (const k of DAY_WORDS) {
    const v = here.searchParams.get(k);
    if (v) q.set(k, v);
  }
  const url = `/orchestrate/today?${q}`;
  const today = useQuery({ queryKey: ['builders-today', url], queryFn: ({ signal }) => get<FloorView>(url, signal), staleTime: 30_000, refetchInterval: 60_000 });
  return today.data ? <BuildersToday m={today.data} /> : null;
}

export function TimelineLook({ b }: { readonly b: Board }) {
  const list = epicsIn(b, b.m.lane)
    .filter((e) => e.likely > 0 && (b.m.zoom !== 'epic' || e.stream.key === b.m.epic?.key))
    .sort(byLineup)
    .slice(0, 12);
  const max = Math.max(1, ...list.map((e) => e.likely));
  const tick = (m: number): string => (max >= 120 ? `${Math.round(m / 60)} h` : minutesText(m));
  return (
    <section className="oz-grp" style={{ '--c': 'var(--ink2)' } as React.CSSProperties}>
      <h3>
        When, in agent time from now, if each started now{' '}
        <span className="kc">
          {list.length} epic{list.length === 1 ? '' : 's'}
        </span>
      </h3>
      {list.length ? (
        <>
          <div className="oz-ticks">
            <span />
            <div>
              <span>now</span>
              <span>{tick(max / 2)}</span>
              <span>{tick(max)}</span>
            </div>
          </div>
          {list.map((e) => (
            <div className="oz-tl" key={e.stream.key}>
              <span className="nm">{e.stream.short ?? e.stream.title}</span>
              <span className="bar2" style={{ '--c': color(e.group), width: `${Math.max(2, (100 * e.likely) / max)}%` } as React.CSSProperties} title={minutesText(e.likely)} />
            </div>
          ))}
        </>
      ) : (
        <div className="none">No epic here has time measured for its open parts.</div>
      )}
    </section>
  );
}
