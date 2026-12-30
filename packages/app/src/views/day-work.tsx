/**
 * Your day's Work lane: each ask as long as it truly sat, from when it came
 * to when it was settled, or to now while it waits; one settled in a minute
 * is only its check. An ask from before the day comes in from the left edge
 * and says how long it sat. One that waits names itself and says how many
 * agents stopped for it. Where the person's yes started an agent, a line
 * runs from the check to the run. Under them what was closed: green by the
 * person, gray with a robot by their agents. Asks that came and were
 * settled together fold into one mark with its count, and so do closes.
 */
import type { ReactNode } from 'react';
import type { Activity } from '../../../hub/src/day/activity.ts';
import { Icon } from '../kit/icon.tsx';
import { plural, waitWord } from './day-bits.tsx';
import { between, clear, pinsOn, px, takeRow, wide, type LaneIn, type Room } from './day-lane.ts';

/** The first row's top, a row, the pins' room under the rows, and the lane's least height, in pixels. */
const TOP = 5;
const ROW = 24;
const PINS = 27;
const LEAST = 36;
/** Half a check's width, and how far it keeps from the day's start. */
const HALF = 8;
/** Asks that came, and were settled, within this many pixels of each other are one mark. */
const TOGETHER = 12;
/** The most rows the asks that wait from today take before the rest share one. */
const WAITS = 3;
/** The least line a waiting ask's words fit inside; a shorter one says them past now. */
const INSIDE = 120;

const settledAt = (a: Activity): number => Date.parse(a.end ?? a.at);
const sat = (a: Activity, now: string | undefined): number => (Date.parse(a.end ?? now ?? a.at) - Date.parse(a.at)) / 60_000;
const agentsBehind = (items: readonly Activity[]): number => items.reduce((n, a) => n + (a.behind?.agents ?? 0), 0);
const agentsWord = (n: number): string => (n ? ` · ${plural(n, 'agent')} ${n === 1 ? 'waits' : 'wait'}` : '');

/** The middle of the times the person took to settle an ask, in minutes. */
export function takes(asks: readonly Activity[]): number | undefined {
  const all = asks.filter((a) => a.settled).map((a) => sat(a, undefined)).sort((p, q) => p - q);
  return all.length ? all[Math.floor((all.length - 1) / 2)] : undefined;
}

/** The lane's line under its name: what waits, and how long the person takes. */
export function workSub(asks: readonly Activity[], closes: readonly Activity[]): ReactNode {
  const waits = asks.filter((a) => !a.settled).length;
  const settled = asks.length - waits;
  const take = takes(asks);
  return (
    <>
      {waits ? <b className="t-acc">{waits === 1 ? '1 waits' : `${waits} wait`}</b> : settled ? `${settled} settled` : `${closes.length} closed`}
      {take !== undefined ? (
        <>
          {' · you take '}
          <b>{waitWord(Math.max(1, take))}</b>
        </>
      ) : waits && closes.length ? (
        ` · ${closes.length} closed`
      ) : null}
    </>
  );
}

const End = ({ a, at }: { readonly a: Activity; readonly at?: number }) => (
  <span className="rb-end" {...(at === undefined ? {} : { style: { left: px(at - HALF), right: 'auto' } })}>
    <Icon name={a.settled === 'declined' ? 'close' : a.settled ? 'check' : 'inbox'} size={10} />
  </span>
);

const said = (a: Activity, l: LaneIn): string => `${a.key ? `${a.key} ` : ''}${a.title} · came ${l.early(a.at) ? l.date(a.at) : l.clock(a.at)}, ${a.settled ? `${a.settled} ${l.clock(a.end ?? a.at)}` : `waits on you${agentsWord(agentsBehind([a]))}`}`;

export function workLane({ asks, closes, l }: { readonly asks: readonly Activity[]; readonly closes: readonly Activity[]; readonly l: LaneIn }): ReactNode {
  const end = l.nowAt !== undefined ? l.x(l.nowAt) : l.width;
  const at = (iso: string): number => Math.max(HALF, l.x(l.min(iso)));
  const rows: Room[][] = [];
  const out: ReactNode[] = [];
  const topOf = (row: number): number => TOP + row * ROW;
  /** Each settled mark, for the line from it to what it started. */
  const checks: { a: Activity; x: number; top: number }[] = [];
  const byCame = [...asks].sort((p, q) => Date.parse(p.at) - Date.parse(q.at));

  // Settled today, from before the day: one line in from the left edge, a check where each came off.
  const oldDone = byCame.filter((a) => a.settled && l.early(a.at)).sort((p, q) => settledAt(p) - settledAt(q));
  if (oldDone.length) {
    const marks: { items: Activity[]; x: number }[] = [];
    for (const a of oldDone) {
      const x = at(a.end ?? a.at);
      const last = marks.at(-1);
      if (last && x - last.x < HALF * 2) last.items.push(a);
      else marks.push({ items: [a], x });
    }
    const row = rows.push([{ l: 0, r: marks.at(-1)!.x + HALF }]) - 1;
    const oldest = [...oldDone].sort((p, q) => Date.parse(p.at) - Date.parse(q.at))[0]!;
    const long = waitWord(sat(oldest, undefined));
    const words = oldDone.length === 1 ? [`‹ came ${l.date(oldest.at)} · `, `sat ${long}`] : [`‹ ${oldDone.length} from earlier · `, `the oldest sat ${long}`];
    const one = oldDone.length === 1 && oldest.settled === 'declined' ? ' s-declined' : '';
    out.push(<i key="old" className={`rb-ln-l${one}`} aria-hidden="true" style={{ left: 0, width: px(marks.at(-1)!.x), top: topOf(row) + 8 }} />);
    // The words sit in the first stretch of the line that holds them, else past its end.
    const spots = [2, ...marks.map((m) => m.x + HALF + 2)];
    const spot = spots.find((s, i) => s + wide(words.join('')) <= (marks[i]?.x ?? l.width + HALF) - HALF);
    if (spot !== undefined)
      out.push(
        <span key="old-w" className="rb-lab" aria-hidden="true" style={{ left: px(spot), top: topOf(row) + 1 }}>
          {words[0]}
          <b>{words[1]}</b>
        </span>,
      );
    for (const m of marks) {
      const a = m.items.at(-1)!;
      for (const i of m.items) checks.push({ a: i, x: m.x, top: topOf(row) });
      out.push(
        <button key={a.id} type="button" className={`rb-ln s-${a.settled}`} style={{ left: px(m.x), width: 0, top: topOf(row) }} {...l.mark(m.items.length === 1 ? a.id : `asks:${a.id}`, m.items, m.items.length === 1 ? said(a, l) : `${m.items.length} from earlier days, settled by ${l.clock(a.end ?? a.at)}`)}>
          <End a={a} />
          {m.items.length > 1 ? <b className="rb-ln-n">{m.items.length}</b> : null}
        </button>,
      );
    }
  }

  const waiting = (items: readonly Activity[], from: number, id: string, lead: string, name: string, rest: string, label: string, short = name): void => {
    const row = rows.push([{ l: from, r: end + HALF }]) - 1;
    const past = end - from < INSIDE;
    const room = past ? l.width - end - HALF * 2 : end - from - HALF * 3;
    const fits = wide(lead + name + rest) <= room;
    out.push(
      <button key={id} type="button" className="rb-ln s-open" style={{ left: px(from), width: px(end - from), top: topOf(row) }} {...l.mark(id, items, label)}>
        <i />
        {room > ROW * 2 ? (
          <span className="rb-lab" aria-hidden="true" style={{ left: px(past ? end - from + HALF + 2 : from < 2 ? 2 : 6), maxWidth: px(room) }}>
            {lead}
            <b>{fits ? name : short}</b>
            {rest}
          </span>
        ) : null}
        <End a={items[0]!} />
      </button>,
    );
  };
  const oldWaits = byCame.filter((a) => !a.settled && l.early(a.at));
  if (oldWaits.length) {
    const a = oldWaits[0]!;
    const behind = agentsWord(agentsBehind(oldWaits));
    if (oldWaits.length === 1) waiting(oldWaits, 0, a.id, '‹ ', a.title, ` · came ${l.date(a.at)}${behind}`, said(a, l));
    else waiting(oldWaits, 0, `asks:${a.id}`, '‹ ', `${oldWaits.length} waiting from earlier`, `, oldest ${l.date(a.at)}${behind}`, `${oldWaits.length} asks from earlier days wait on you, the oldest since ${l.date(a.at)}`);
  }
  const base = rows.length;
  const news = byCame.filter((a) => !a.settled && !l.early(a.at));
  const alone = news.length > WAITS ? [...news].sort((p, q) => (q.behind?.agents ?? 0) - (p.behind?.agents ?? 0) || Date.parse(p.at) - Date.parse(q.at)).slice(0, WAITS - 1) : news;
  for (const a of news.filter((n) => alone.includes(n))) waiting([a], at(a.at), a.id, '', a.title, agentsWord(agentsBehind([a])), said(a, l));
  const more = news.filter((n) => !alone.includes(n));
  if (more.length) waiting(more, at(more[0]!.at), `asks:${more[0]!.id}`, '', `${more.length} more wait`, agentsWord(agentsBehind(more)), `${more.length} more asks wait on you, from ${l.clock(more[0]!.at)}`, `${more.length} more`);

  // Settled the day they came: as long as each sat.
  const groups: { items: Activity[]; left: number; right: number }[] = [];
  for (const a of byCame.filter((x) => x.settled && !l.early(x.at))) {
    const left = at(a.at);
    const right = Math.max(left, at(a.end ?? a.at));
    const g = groups.findLast((o) => o.items[0]!.settled === a.settled && Math.abs(o.left - left) <= TOGETHER && Math.abs(o.right - right) <= TOGETHER);
    if (g) {
      g.items.push(a);
      g.right = Math.max(g.right, right);
    } else groups.push({ items: [a], left, right });
  }
  for (const { items, left, right } of groups) {
    const a = items[0]!;
    const n = items.length;
    const row = takeRow(rows, Math.min(left, right - HALF) - 2, right + HALF + (n > 1 ? 12 : 0) + 2, base)!;
    for (const i of items) checks.push({ a: i, x: right, top: topOf(row) });
    const long = waitWord(sat(a, undefined));
    out.push(
      <button key={a.id} type="button" className={`rb-ln s-${a.settled}`} style={{ left: px(left), width: px(right - left), top: topOf(row) }} {...l.mark(n === 1 ? a.id : `asks:${a.id}`, items, n === 1 ? said(a, l) : `${n} asks came ${l.clock(a.at)}, all ${a.settled}`)}>
        <i />
        {n === 1 && right - left >= wide(long) + HALF * 2 ? (
          <span className="rb-lab" aria-hidden="true" style={{ left: 6 }}>
            {long}
          </span>
        ) : null}
        <End a={a} />
        {n > 1 ? <b className="rb-ln-n">{n}</b> : null}
      </button>,
    );
  }

  const pinTop = TOP + rows.length * ROW;
  const pins = pinsOn(closes, (a) => (a.byAgent ? 'agent' : 'you'), l);
  const under: Room[] = pins.map((p) => ({ l: p.x - (p.items.length > 1 ? 21 : 13), r: p.x + (p.items.length > 1 ? 21 : 13) }));
  const started = checks.flatMap(({ a, x, top }) => {
    if (!a.started) return [];
    const words = `started ${a.started.key}`;
    const r = x + HALF + 6 + 14 + wide(words);
    if (r > l.width || !clear(under, x - 1, r)) return [];
    under.push({ l: x - 1, r });
    return [{ a, x, top, words }];
  });
  const height = Math.max(LEAST, pinTop + (pins.length || started.length ? PINS : 0));
  return (
    <div className="rb-track rb-work" style={{ width: px(l.width), height }}>
      {started.length ? (
        <svg className="rb-led" width={l.width} height={height} aria-hidden="true">
          {started.map(({ a, x, top }) => (
            <path key={a.id} d={`M${x} ${top + HALF * 2 + 2} V${pinTop + 9} H${x + HALF + 4}`} />
          ))}
        </svg>
      ) : null}
      {out}
      {started.map(({ a, x, words }) => (
        <a key={`s:${a.id}`} className="rb-led-w" href={a.started!.href} style={{ left: px(x + HALF + 6), top: pinTop + 1 }}>
          <Icon name="bot" size={11} />
          {words}
        </a>
      ))}
      {pins.map(({ items, x }, i) => {
        const a = items[0]!;
        const n = items.length;
        const words = a.byAgent ? '' : n === 1 ? (a.key ?? 'you') : 'you';
        const from = x + (n > 1 ? 21 : 13);
        const fits = words && from + wide(words) <= l.width && clear(under.filter((_, k) => k !== i), from, from + wide(words));
        return [
          <button key={a.id} type="button" className={`rb-pin dk-${a.byAgent ? 'run' : 'closed'}`} style={{ left: px(x), top: pinTop }} {...l.mark(n === 1 ? a.id : `closed:${a.id}`, items, n === 1 ? `Closed ${a.byAgent ? 'by your agent' : 'by you'}: ${a.key ? `${a.key} ` : ''}${a.title}, ${l.clock(a.at)}` : `${n} closed by ${a.byAgent ? 'your agents' : 'you'}, ${between(items, l)}`)}>
            <Icon name={a.byAgent ? 'bot' : 'check'} size={12} />
            {n > 1 ? <b>{n}</b> : null}
          </button>,
          fits ? (
            <span key={`c:${a.id}`} className="rb-lab" aria-hidden="true" style={{ left: px(from), top: pinTop + 3 }}>
              {words}
            </span>
          ) : null,
        ];
      })}
    </div>
  );
}
