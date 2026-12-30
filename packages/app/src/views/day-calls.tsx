/**
 * Your day's Calls lanes, for a person who answers a call queue, runs one,
 * or both. The person's own row says two things: on top their phone (what
 * they took, as long as the talk, and what rang them that a teammate took),
 * and under it what the team owes (a missed call, a line until someone
 * reaches the caller, and how they were reached). For one who runs queues,
 * a line for each: a tick for each call, a ring for each one missed, and
 * the stretch where calls rang no one. A miss says what is owed, and a gap
 * says when nobody was there; neither ever names a person as its cause.
 */
import type { ReactNode } from 'react';
import type { Activity } from '../../../hub/src/day/activity.ts';
import { reachedText, type PhoneCall, type ReachedBy } from '../../../hub/src/day/phone.ts';
import { Icon, type IconName } from '../kit/icon.tsx';
import { plural } from './day-bits.tsx';
import { clear, px, takeRow, wide, type LaneIn, type Room } from './day-lane.ts';
import { DAY_MIN } from './day-plot.ts';

/** The top line's marks, the first owed line under it, and a row of them, in pixels. */
const TOOK = 6;
const OWED = 36;
const ROW = 22;
/** Half a disc, and how near two of one kind share one. */
const HALF = 8;
const NEAR = 17;
/** The most calls still owed that take a row each; the rest share one line. */
const ALONE = 3;
/** The least room a caller still owed a call is named in, cut short. */
const CUT = 56;
/** On a queue's line: where its ticks and its rings sit, half a ring, and how near two share one. */
const TICK = 7;
const RING = 21;
const RING_HALF = 6;
const RING_NEAR = 14;
/** This many calls that rang no one, each within this many minutes of the last, are one gap. */
const GAP_MIN = 3;
const GAP_NEAR = 30;

const BACK: Readonly<Record<ReachedBy, IconName>> = { phone: 'phone', mail: 'mail', check: 'check' };

/** A caller on the lane, where room is short: the customer, else the number without its area. */
export function callerOf(a: Activity): string {
  const n = a.phone?.number;
  const m = !a.phone?.customer && n ? /^\+1\d{3}(\d{3})(\d{4})$/.exec(n) : null;
  return m ? `${m[1]}-${m[2]}` : a.title;
}

/** What a call's mark says, whole. */
export function phoneWord(a: Activity, l: Pick<LaneIn, 'clock' | 'early' | 'weekday'>): string {
  const p = a.phone!;
  const at = `${l.early(a.at) ? `${l.weekday(a.at)} ` : ''}${l.clock(a.at)}`;
  const long = p.minutes ? `, ${p.minutes} min` : '';
  const again = p.again ? `, call ${p.again} in two days` : '';
  if (p.how === 'took') return `You took a call from ${a.title}, ${at}${long}${again}`;
  if (p.how === 'peer') return `${p.by ?? 'A teammate'} took a call from ${a.title}${p.mine ? ' that rang you' : ''}, ${at}${long}${again}`;
  const how = p.reached ? `, ${reachedText(p.reached)}${p.reached.at ? ` ${l.clock(p.reached.at)}` : ''}` : p.owed ? ', still owed a call' : '';
  return `Missed call from ${a.title}, ${at}${p.rang ? '' : ', rang no one'}${p.voicemail ? ', left a voicemail' : ''}${again}${how}`;
}

/** A Calls lane's line under its name: who is owed a call, then how many calls. */
export function callsSub(calls: readonly Activity[], own: boolean): ReactNode {
  const owed = calls.filter((a) => a.phone?.owed).length;
  const took = calls.filter((a) => a.phone?.how === 'took').length;
  const rest = own ? `${took} taken` : plural(calls.length, 'call');
  return (
    <>
      {owed ? (
        <>
          <b className="t-bad">{owed} owed a call</b>
          {' · '}
        </>
      ) : null}
      {rest}
    </>
  );
}

const Ring = ({ p }: { readonly p: PhoneCall }) => (
  <span className={`rb-miss${p.rang ? '' : ' none'}`}>
    <Icon name={p.voicemail ? 'mic' : 'phone'} size={9} />
  </span>
);
const Reached = ({ how, at }: { readonly how: ReachedBy; readonly at: number }) => (
  <span className="rb-back-ok" style={{ left: px(at) }}>
    <Icon name={BACK[how]} size={9} />
  </span>
);
const Again = ({ n }: { readonly n: number | undefined }) => (n ? <i className="rb-again">{n}</i> : null);

/** Where a missed call's line ends: when its caller was reached, when it stopped being owed, or now. None for one that was owed nothing. */
function endOf(a: Activity, l: LaneIn): number | undefined {
  const edge = l.nowAt !== undefined ? l.x(l.nowAt) : l.width;
  const p = a.phone!;
  const until = p.reached?.at ?? (p.owed || p.until ? p.until : undefined);
  if (until) return Math.min(edge, l.x(l.min(until)));
  return p.owed ? edge : undefined;
}
/** Whether the caller was reached inside the day drawn, so the line ends in how. */
const reachedIn = (a: Activity, l: LaneIn): boolean => !!a.phone?.reached && (!a.phone.reached.at || l.min(a.phone.reached.at) < DAY_MIN);

/** The person's own row: their phone, and under it what the team owes. */
export function callsLane({ calls, l }: { readonly calls: readonly Activity[]; readonly l: LaneIn }): ReactNode {
  const at = (a: Activity): number => Math.max(HALF, l.x(l.min(a.at)));
  const byTime = [...calls].sort((p, q) => Date.parse(p.at) - Date.parse(q.at));

  // Their phone: calls of one kind that would cover each other are one mark, with how many.
  const top: { items: Activity[]; x: number; bar: number }[] = [];
  for (const a of byTime.filter((c) => c.phone!.how !== 'missed')) {
    const x = at(a);
    const bar = a.phone!.how === 'took' ? Math.max(0, l.x(l.min(a.end ?? a.at)) - x) : 0;
    const last = top.at(-1);
    if (last && last.items[0]!.phone!.how === a.phone!.how && x - last.x - last.bar < NEAR) {
      last.items.push(a);
      last.bar = Math.max(last.bar, x + bar - last.x);
    } else top.push({ items: [a], x: last ? Math.max(x, last.x + last.bar + NEAR) : x, bar });
  }
  const phone = top.map(({ items, x, bar }, i) => {
    const a = items[0]!;
    const p = a.phone!;
    const n = items.length;
    const took = p.how === 'took';
    const from = took ? Math.max(HALF + 2, bar + HALF) : HALF + 2;
    const room = (top[i + 1] ? top[i + 1]!.x - HALF : l.width) - x - from;
    const minutes = p.minutes ? ` ${p.minutes} min` : '';
    const name = n > 1 ? `${n} calls` : took ? callerOf(a) : `${p.by ?? 'A teammate'} took it`;
    const tail = n > 1 || !took ? '' : p.who ? ' Who?' : minutes;
    const all = wide(name + tail) <= room;
    return (
      <button key={a.id} type="button" className={`rb-call${took ? '' : ' peer'}`} style={{ left: px(x), top: TOOK, width: px(Math.max(1, bar)) }} {...l.mark(n === 1 ? a.id : `calls:${a.id}`, items, n === 1 ? phoneWord(a, l) : `${n} calls ${took ? 'you took' : 'your teammates took'}, from ${l.clock(a.at)}`)}>
        {took ? <i className="rb-call-l" style={{ width: px(HALF + bar) }} /> : null}
        <span className="rb-call-d">
          <Icon name="phone" size={9} />
        </span>
        <Again n={items.at(-1)!.phone!.again} />
        {all || wide(name) <= room ? (
          <span className="rb-lab" style={{ left: px(from) }}>
            {name}
            {all && tail ? p.who ? <b className="t-acc">{tail}</b> : <em>{tail}</em> : null}
          </span>
        ) : null}
      </button>
    );
  });

  // What the team owes: each row's marks keep the room they draw in, and words come only where none is taken.
  const missed = byTime.filter((c) => c.phone!.how === 'missed');
  const rows: Room[][] = [];
  const later: (() => ReactNode)[] = [];
  const topOf = (row: number): number => OWED + row * ROW;
  /** Words at the end of a mark, drawn once every mark has its place, and only where the next one on the row leaves them room. */
  const words = (row: number, id: string, from: number, what: ReactNode, said: string, cls = ''): void => {
    later.push(() => {
      const next = Math.min(l.width, ...rows[row]!.filter((r) => r.l >= from).map((r) => r.l));
      return from + wide(said) <= next ? (
        <span key={`w:${id}`} className={`rb-lab${cls}`} aria-hidden="true" style={{ left: px(from), top: topOf(row) + 1 }}>
          {what}
        </span>
      ) : null;
    });
  };
  const lines: ReactNode[] = [];
  const line = (row: number, id: string, from: number, to: number, open: boolean): void => {
    if (to > from) lines.push(<i key={`l:${id}`} className={`rb-owed-l${open ? ' on' : ''}`} aria-hidden="true" style={{ left: px(from), top: topOf(row) + 7, width: px(to - from) }} />);
  };

  // From an earlier day and reached today: one line in from the left edge, ending in how each was reached.
  const oldDone = missed.filter((a) => l.early(a.at) && reachedIn(a, l)).sort((p, q) => (endOf(p, l) ?? 0) - (endOf(q, l) ?? 0));
  if (oldDone.length) {
    const ends = oldDone.map((a) => Math.max(HALF, endOf(a, l) ?? HALF));
    const last = ends.at(-1)!;
    const row = rows.push([{ l: 0, r: last + HALF }]) - 1;
    line(row, 'old', 0, last, false);
    oldDone.forEach((a, i) => {
      lines.push(
        <button key={a.id} type="button" className="rb-owed" style={{ left: px(Math.max(ends[i]!, i ? ends[i - 1]! + NEAR : 0)), top: topOf(row), width: 0 }} {...l.mark(a.id, [a], phoneWord(a, l))}>
          <Reached how={a.phone!.reached!.how} at={0} />
        </button>,
      );
    });
    const from = oldDone.length === 1 ? `‹ ${l.weekday(oldDone[0]!.at)}` : `‹ ${oldDone.length} from earlier`;
    if (2 + wide(from) <= ends[0]! - HALF) lines.push(<span key="w:old" className="rb-lab" aria-hidden="true" style={{ left: 2, top: topOf(row) + 1 }}>{from}</span>);
    const by = reachedText(oldDone.at(-1)!.phone!.reached!);
    if (oldDone.length === 1) words(row, 'old-by', last + 10, by, by);
  }
  for (const a of missed.filter((c) => !l.early(c.at) && !c.phone!.owed)) {
    const p = a.phone!;
    const x = at(a);
    const ended = endOf(a, l);
    const how = reachedIn(a, l) ? p.reached : undefined;
    const end = ended === undefined ? (how ? x + NEAR + 1 : x) : Math.max(ended, x + (how ? NEAR + 1 : 0));
    const row = takeRow(rows, x - HALF, end + HALF)!;
    line(row, a.id, x + HALF, end - (how ? HALF : 0), false);
    lines.push(
      <button key={a.id} type="button" className="rb-owed" style={{ left: px(x), top: topOf(row), width: px(end - x) }} {...l.mark(a.id, [a], phoneWord(a, l))}>
        <Ring p={p} />
        <Again n={p.again} />
        {how ? <Reached how={how.how} at={end - x} /> : null}
      </button>,
    );
    if (how) words(row, a.id, end + 10, reachedText(how), reachedText(how));
  }

  // Still owed: a line to now. On a day gone by, one reached on a later day was still owed at its end.
  const edge = l.nowAt !== undefined ? l.x(l.nowAt) : l.width;
  const oldOwed = missed.filter((a) => l.early(a.at) && !reachedIn(a, l) && (a.phone!.owed || a.phone!.reached));
  const still = oldOwed.some((a) => a.phone!.owed);
  if (oldOwed.length) {
    const a = oldOwed[0]!;
    const row = takeRow(rows, 0, edge)!;
    line(row, 'owed-old', 0, edge, still);
    const n = oldOwed.length;
    const who = callerOf(a);
    const rest = n === 1 ? `, ${l.weekday(a.at)}${a.phone!.voicemail ? ', voicemail' : ''}` : ` owed from earlier, oldest ${l.weekday(a.at)}`;
    const name = n === 1 ? who : String(n);
    lines.push(
      <button key={a.id} type="button" className="rb-owed old" style={{ left: 0, top: topOf(row), width: px(edge) }} {...l.mark(n === 1 ? a.id : `calls:${a.id}`, oldOwed, n === 1 ? phoneWord(a, l) : `${n} callers from earlier days ${still ? 'are still' : 'were'} owed a call, the oldest since ${l.weekday(a.at)}`)}>
        <span className={`rb-lab${still ? ' t-bad' : ''}`} style={{ left: 2, maxWidth: px(edge - 4) }}>
          {'‹ '}
          <b>{name}</b>
          {rest}
        </span>
      </button>,
    );
  }
  const owed = missed.filter((a) => !l.early(a.at) && a.phone!.owed);
  const alone = owed.length > ALONE ? ALONE - 1 : owed.length;
  for (const a of owed.slice(0, alone)) {
    const x = Math.min(at(a), edge);
    const row = takeRow(rows, x - HALF, Math.max(edge, x + HALF))!;
    const vm = a.phone!.voicemail ? ', voicemail' : '';
    line(row, a.id, x + HALF, edge, true);
    lines.push(
      <button key={a.id} type="button" className="rb-owed" style={{ left: px(x), top: topOf(row), width: px(edge - x) }} {...l.mark(a.id, [a], phoneWord(a, l))}>
        <Ring p={a.phone!} />
        <Again n={a.phone!.again} />
      </button>,
    );
    // Inside its own line where that is long enough, else past now: the caller and that they spoke, else the caller, cut to the line's room.
    const from = Math.max(edge, x + HALF) + 4;
    const tail = [vm, ''].find((t) => x + 12 + wide(callerOf(a) + t) <= edge || from + wide(callerOf(a) + t) <= l.width);
    const inside = tail === undefined || x + 12 + wide(callerOf(a) + tail) <= edge;
    if (tail === undefined && edge - x - 12 < CUT) continue;
    lines.push(
      <span key={`w:${a.id}`} className="rb-lab t-bad" aria-hidden="true" style={{ left: px(inside ? x + 12 : from), top: topOf(row) + 1, ...(tail === undefined ? { maxWidth: px(edge - x - 16) } : {}) }}>
        <b>{callerOf(a)}</b>
        {tail}
      </span>,
    );
  }
  const shared = owed.slice(alone);
  if (shared.length) {
    const first = at(shared[0]!);
    const row = takeRow(rows, first - HALF, edge)!;
    line(row, 'shared', first, edge, true);
    let x = -Infinity;
    for (const a of shared) {
      x = Math.max(at(a), x + NEAR);
      lines.push(
        <button key={a.id} type="button" className="rb-owed" style={{ left: px(x), top: topOf(row), width: 0 }} {...l.mark(a.id, [a], phoneWord(a, l))}>
          <Ring p={a.phone!} />
        </button>,
      );
    }
    const said = `${shared.length} more owed`;
    if (x + 12 + wide(said) <= Math.max(edge, l.width)) lines.push(<span key="w:shared" className="rb-lab t-bad" aria-hidden="true" style={{ left: px(x + 12), top: topOf(row) + 1 }}>{said}</span>);
  }
  return (
    <div className="rb-track rb-calls" style={{ width: px(l.width), height: OWED + ROW * Math.max(1, rows.length) }}>
      <i className="rb-mid" style={{ top: OWED - HALF }} />
      {lines}
      {later.map((draw) => draw())}
      {phone}
    </div>
  );
}

/** The stretches where calls rang no one, one after another. */
export function gapsOf(calls: readonly Activity[]): Activity[][] {
  const out: Activity[][] = [];
  for (const a of calls.filter((c) => c.phone!.how === 'missed' && !c.phone!.rang)) {
    const last = out.at(-1);
    if (last && (Date.parse(a.at) - Date.parse(last.at(-1)!.at)) / 60_000 <= GAP_NEAR) last.push(a);
    else out.push([a]);
  }
  return out.filter((g) => g.length >= GAP_MIN);
}

/** One queue's line, for the person who runs it. */
export function queueLane({ id, calls, l }: { readonly id: string; readonly calls: readonly Activity[]; readonly l: LaneIn }): ReactNode {
  const byTime = [...calls].sort((p, q) => Date.parse(p.at) - Date.parse(q.at));
  const at = (a: Activity): number => (l.early(a.at) ? 0 : Math.max(RING_HALF, l.x(l.min(a.at))));
  const markOf = (a: Activity): string => `queue:${id}:${a.id}`;
  const ticks: { items: Activity[]; x: number }[] = [];
  for (const a of byTime.filter((c) => c.phone!.how !== 'missed')) {
    const x = at(a);
    const last = ticks.at(-1);
    if (last && x - last.x < TICK) last.items.push(a);
    else ticks.push({ items: [a], x });
  }
  const gaps = gapsOf(byTime.filter((a) => !l.early(a.at)));
  const inGap = new Set(gaps.flat());
  // A gap is one ring with its count; any other rings that would cover each other share one.
  const rings: { items: Activity[]; x: number }[] = gaps.map((g) => ({ items: g, x: (at(g[0]!) + at(g.at(-1)!)) / 2 }));
  for (const a of byTime.filter((c) => c.phone!.how === 'missed' && !inGap.has(c))) {
    const x = at(a);
    const near = rings.find((r) => Math.abs(r.x - x) < RING_NEAR);
    if (near) near.items.push(a);
    else rings.push({ items: [a], x });
  }
  const ends = rings.flatMap(({ items, x }) =>
    items.flatMap((a) => {
      const end = endOf(a, l);
      return end === undefined ? [] : [{ a, x, end: Math.max(end, x + RING_NEAR), done: reachedIn(a, l) }];
    }),
  );
  const taken: Room[] = ticks.map((t) => ({ l: t.x - 2, r: t.x + 6 }));
  return (
    <div className="rb-track rb-queue" style={{ width: px(l.width) }}>
      <i className="rb-mid" />
      {gaps.map((g) => {
        const from = Math.max(0, at(g[0]!) - RING_HALF);
        const to = at(g.at(-1)!) + RING_HALF;
        const time = (a: Activity): string => l.clock(a.at).replace(/ [AP]M$/, '');
        const short = `${g.length} calls rang no one`;
        // The whole of it where there is room, else how many.
        const words = [`${short}, ${time(g[0]!)} to ${time(g.at(-1)!)}`, short].find((s) => to + 4 + wide(s) <= l.width && clear(taken, to + 4, to + 4 + wide(s)));
        return [
          <i key={`g:${g[0]!.id}`} className="rb-gap" aria-hidden="true" style={{ left: px(from), width: px(to - from) }} />,
          words ? (
            <span key={`w:${g[0]!.id}`} className="rb-lab t-bad" aria-hidden="true" style={{ left: px(to + 4), top: 3 }}>
              {words}
            </span>
          ) : null,
        ];
      })}
      {ticks.map(({ items, x }) => (
        <button key={items[0]!.id} type="button" className="rb-qk" style={{ left: px(x) }} {...l.mark(markOf(items[0]!), items, items.length === 1 ? phoneWord(items[0]!, l) : `${items.length} calls, ${l.clock(items[0]!.at)} to ${l.clock(items.at(-1)!.at)}`)} />
      ))}
      {ends.map(({ a, x, end, done }) => (
        <i key={`l:${a.id}`} className={`rb-owed-l${done ? '' : ' on'}`} aria-hidden="true" style={{ left: px(x + RING_HALF), top: RING + 7, width: px(Math.max(0, end - x - RING_HALF * (done ? 2 : 1))) }} />
      ))}
      {rings.map(({ items, x }) => {
        const a = items[0]!;
        const n = items.length;
        const none = items.every((i) => !i.phone!.rang);
        if (n === 1 && l.early(a.at)) return null;
        return (
          <button key={a.id} type="button" className={`rb-miss${n > 1 ? '' : ' sm'}${none ? ' none' : ''}`} style={{ left: px(x), top: n > 1 ? RING : RING + 1 }} {...l.mark(markOf(a), items, n === 1 ? phoneWord(a, l) : `${n} missed calls, ${l.clock(a.at)} to ${l.clock(items.at(-1)!.at)}${none ? ', rang no one' : ''}`)}>
            {n > 1 ? n : null}
          </button>
        );
      })}
      {ends.filter((e) => e.done).map(({ a, end }) => (
        <button key={`e:${a.id}`} type="button" className="rb-back-ok sm" style={{ left: px(end), top: RING + 1 }} {...l.mark(`back:${id}:${a.id}`, [a], phoneWord(a, l), 'loose')} />
      ))}
    </div>
  );
}
