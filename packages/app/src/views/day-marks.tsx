/**
 * Your day's lanes, each a track on the elastic axis (`day-axis.ts`).
 * Calendar: a strip of what the calendar says the person is (out of
 * office, busy, tentative) for each entry that is no meeting, and under it
 * each meeting and call, from its start to its end, led by the faces of
 * who it is with (never the person, whose calendar it is) and a count of
 * the rest. A box with room says its title beside them; a shorter one
 * shows only the faces, and the shortest one face. Mail: a dot for each
 * mail that came, above the line, and each sent, below it, a dashed arc
 * from a reply to what it answers. A colleague's mail, in or sent, is their
 * face, ringed in its lane's color with an arrow for its way; a dot's ring,
 * size, and corners say where it came from or went and what became of it. Work: each ask a span from when
 * it came to when it was settled, or to now while it waits (asks that came
 * together and stand the same fold into one span), and each close a
 * pin. Made for you: a pin for the journal each hour it was written, with
 * how many times, and one for each job report and showcase. Pins of one kind
 * that crowd fold into one with its count. Agents: a bar for each run. Each lane is drawn by a plain
 * call, not as a component, so the ribbon knows every mark before it
 * draws the card one of them opens.
 */
import type { CSSProperties, ReactNode } from 'react';
import { runLane, type LaneMark, type LaneRun, type RunLaneLayout } from '@vantage/layout/run-lane';
import { RunLane } from '../kit/run-lane.tsx';
import type { Activity } from '../../../hub/src/day/activity.ts';
import { saidRuns } from '../../../hub/src/day/fold.ts';
import { Icon } from '../kit/icon.tsx';
import { initials } from '../lib/people.ts';
import { columnsOf, pinsOf, rowsByPixels, type Pin } from './day-axis.ts';
import { isTalk } from './day-plot.ts';
import { APP, JOIN_EARLY_MIN, MADE, SHOW, calWord, madeCount, minutesWord, talkName } from './day-bits.tsx';
import { pulseStrip, type PulseBar } from './day-pulse.tsx';

/** What a mark carries: what it opens, and the words its tip and a reader say. */
export type MarkOf = (id: string, items: readonly Activity[], label: string) => Record<string, unknown>;

export interface LaneIn {
  readonly x: (m: number) => number;
  readonly min: (at: string) => number;
  /** Now, in minutes and as an instant, on today alone. */
  readonly nowAt: number | undefined;
  readonly now: string | undefined;
  readonly width: number;
  readonly mark: MarkOf;
  readonly clock: (at: string) => string;
  /** Colleagues' photos by photo id; a missing one draws initials. */
  readonly photos: ReadonlyMap<string, string | null>;
}

/** The calendar's strip, and each meeting's row, in pixels. */
const STRIP_H = 24;
const MEET_ROW = 48;
/** The room between two meetings back to back, and the least a meeting is drawn at. */
const MEET_GAP = 3;
const MEET_MIN = 18;
/** At this width a meeting says its title beside its faces; below the next its box holds no second line. */
const TITLE_AT = 140;
const LINES_AT = 64;
/** The padding beside a meeting's faces, in a box with two lines and in one without. */
const FACES_PAD = 14;
const FACE_PAD = 6;
/** A face, the step to the next one, the most a box shows, and the room its count of the rest takes. */
const FACE = 22;
const FACE_STEP = 16;
const FACES = 3;
const MORE_W = 24;
/** The most room faces take beside a title. */
const FACES_ROOM = FACE + FACE_STEP * (FACES - 1) + MORE_W;
/** The Comms lane: its height, the line between what came and what was sent, a column's width (a face or a count, and a gap), and a dot's step up its column. */
export const MAIL_H = 72;
const MID = 46;
const COL = 24;
/** How far a mail or a chat keeps from the day's start, so a face is drawn whole. */
const FACE_BACK = 18;
const STEP = 13;
/** The most dots a column of mail draws before the rest are a count. */
const IN_STACK = 3;
const OUT_STACK = 2;
/** The work lane: an ask's row, and the least width an ask is drawn at, waiting or settled. */
const ASK_ROW = 24;
const ASK_WAIT_W = 140;
const ASK_DONE_W = 92;
/** A pin's room, its count beside its icon, so pins never cover each other. */
const PIN_ROOM = 42;
/** How far a pin keeps from the day's start and from now, so it is drawn whole and in what has happened. */
const PIN_BACK = 21;

const px = (n: number): string => `${Math.round(n)}px`;

export function calendarLane({ cal, l }: { readonly cal: readonly Activity[]; readonly l: LaneIn }): ReactNode {
  const entries = cal.filter((a) => a.kind === 'entry').sort((p, q) => l.min(q.end ?? q.at) - l.min(q.at) - (l.min(p.end ?? p.at) - l.min(p.at)));
  const talks = cal
    .filter(isTalk)
    .map((a) => {
      const left = l.x(l.min(a.at));
      const soon = !!a.join && l.nowAt !== undefined && l.min(a.at) - l.nowAt <= JOIN_EARLY_MIN && l.min(a.end ?? a.at) > l.nowAt;
      return { a, left, right: left + Math.max(l.x(l.min(a.end ?? a.at)) - left - MEET_GAP, MEET_MIN), soon };
    })
    .sort((p, q) => p.left - q.left);
  const rows = rowsByPixels(
    talks.map((t) => ({ l: t.left, r: t.right })),
    MEET_GAP,
  );
  const top = entries.length ? STRIP_H + 4 : 6;
  const height = talks.length ? top + rows.count * MEET_ROW : top + 2;
  return (
    <div className="rb-track rb-cal" style={{ width: px(l.width), height }}>
      {entries.map((a) => {
        const left = l.x(l.min(a.at));
        const w = Math.max(6, l.x(l.min(a.end ?? a.at)) - left - 2);
        const show = SHOW[a.show ?? 'busy'];
        return (
          <button key={a.id} type="button" className={`rb-st s-${a.show ?? 'busy'}`} style={{ left: px(left), width: px(w) }} {...l.mark(a.id, [a], `${show}, ${a.title}${a.allDay ? ', all day' : ''}`)}>
            <span>{w > 70 ? `${show} · ${a.title}` : ''}</span>
          </button>
        );
      })}
      {talks.map(({ a, left, right, soon }, i) => {
        const later = l.nowAt !== undefined && l.min(a.at) > l.nowAt;
        const where = a.kind === 'call' ? minutesWord(l.min(a.end ?? a.at) - l.min(a.at)) : `${a.joins ? APP[a.joins] : 'In person'}${a.show === 'tentative' ? ' · Tentative' : ''}`;
        const w = right - left;
        const wide = w >= TITLE_AT;
        const lines = w >= LINES_AT;
        const faces = a.who.length > 0;
        return (
          <button key={a.id} type="button" className={`rb-ev dk-${a.kind}${later ? ' later' : ''}${a.show === 'tentative' ? ' tent' : ''}${wide ? '' : lines ? ' mid' : ' tiny'}`} style={{ left: px(left), width: px(w), top: top + rows.rows[i]! * MEET_ROW }} {...l.mark(a.id, [a], `${calWord(a)}: ${talkName(a)}, ${l.clock(a.at)} to ${l.clock(a.end ?? a.at)}, ${where}`)}>
            <span className="rb-r1">
              {faces ? <Faces a={a} room={wide ? Math.min(w / 2, FACES_ROOM) : w - (lines ? FACES_PAD : FACE_PAD)} photos={l.photos} /> : <Icon name={a.kind === 'call' ? 'phone' : 'video'} size={13} />}
              {wide || (!faces && lines) ? <span className="rb-et">{talkName(a)}</span> : null}
              {soon && wide ? <span className="rb-join">Join</span> : null}
              {a.transcript === 'ready' && wide ? (
                <span className="rb-tx" title="Transcript ready">
                  <Icon name="quote" size={10} />
                </span>
              ) : null}
            </span>
            {!lines ? null : wide ? (
              <span className="rb-r2">
                {l.clock(a.at)} to {l.clock(a.end ?? a.at)} · {where}
              </span>
            ) : (
              <span className="rb-r2">{soon ? <span className="rb-join">Join</span> : `${bare(l.clock(a.at))} to ${bare(l.clock(a.end ?? a.at))}`}</span>
            )}
          </button>
        );
      })}
    </div>
  );
}

/** A time with no half of the day and no :00, for a box too short to say more: 9:30, 10. */
const bare = (t: string): string => t.replace(/\s?[AP]M$/, '').replace(/:00$/, '');

/** The faces of who a meeting is with, as many as the room takes up to three, and a count of the rest when it has room beside them. */
function Faces({ a, room, photos }: { readonly a: Activity; readonly room: number; readonly photos: LaneIn['photos'] }) {
  const all = Math.max(a.who.length, (a.people ?? a.who.length + 1) - 1);
  const fits = (k: number): boolean => FACE + FACE_STEP * (k - 1) + (all > k ? MORE_W : 0) <= room;
  let k = Math.min(FACES, a.who.length);
  while (k > 1 && !fits(k)) k--;
  return (
    <span className="rb-faces">
      {a.who.slice(0, k).map((name, i) => {
        const id = a.faces?.[i];
        const photo = id ? photos.get(id) : undefined;
        return (
          <i key={i} className="rb-mf" aria-hidden="true">
            {photo ? <img src={photo} alt="" /> : initials(name)}
          </i>
        );
      })}
      {all > k && fits(k) ? <span className="rb-more">+{all - k}</span> : null}
    </span>
  );
}

/** What a Comms mark says: a mail by its subject, a chat by who and where, with how many messages. */
function commsWord(a: Activity, items: readonly Activity[], up: boolean): string {
  const more = !up && (a.people ?? 0) > 1 ? (a.people ?? 0) - 1 : 0;
  if (a.kind === 'said-in' || a.kind === 'said-out') {
    const n = items.length > 1 ? `, ${items.length} messages` : '';
    const where = a.channel ? `in ${a.channel}` : a.title;
    return up ? `${a.who[0] ?? 'Someone'} ${a.channel ? 'posted' : 'wrote'} ${a.channel ? where : `in a chat${a.who[0] === a.title ? '' : `, ${where}`}`}${n}${a.manager ? ', your manager' : ''}${a.mention ? ', names you' : ''}${a.outside ? ', from outside' : ''}${a.bot ? ', not a person' : ''}` : `You wrote ${a.channel ? where : `to ${a.who.join(', ') || where}`}${n}${a.manager ? ', to your manager' : ''}${a.outside ? ', went outside' : ''}`;
  }
  return up
    ? `${a.who[0] ?? 'Someone'}: ${a.title}${a.manager ? ', your manager' : ''}${a.alert ? ', an alert' : ''}${a.important ? ', important' : ''}${a.outside ? ', from outside' : ''}${a.moved ? `, ${a.moved}` : ''}`
    : `To ${a.who.join(', ') || 'nobody named'}${more > a.who.length - 1 ? ` and ${more - a.who.length + 1} more` : ''}: ${a.title}${a.manager ? ', to your manager' : ''}${a.outside ? ', went outside' : ''}`;
}

/** The Comms lane: mail and Teams chats that came above the line, and what the person sent below it. */
export function commsLane({ ins, outs, l }: { readonly ins: readonly Activity[]; readonly outs: readonly Activity[]; readonly l: LaneIn }): ReactNode {
  // A Teams chat is one mark for its run of messages, at its first; a mail is one mark of its own.
  const runOf = new Map<string, readonly Activity[]>();
  const marked = (all: readonly Activity[]): Activity[] => {
    const said = all.filter((a) => a.kind === 'said-in' || a.kind === 'said-out');
    const runs = saidRuns(said);
    for (const r of runs) runOf.set(r.items[0]!.id, r.items);
    return [...all.filter((a) => a.kind === 'mail-in' || a.kind === 'mail-out'), ...runs.map((r) => r.items[0]!)];
  };
  const itemsOf = (a: Activity): readonly Activity[] => runOf.get(a.id) ?? [a];
  const came = columnsOf(marked(ins).map((a) => ({ a, x: Math.max(FACE_BACK, l.x(l.min(a.at))) })), COL);
  const sent = columnsOf(marked(outs).map((a) => ({ a, x: Math.max(FACE_BACK, l.x(l.min(a.at))) })), COL);
  const at = new Map<string, { x: number; y: number }>();
  const dots: ReactNode[] = [];
  const lay = (s: ReturnType<typeof columnsOf>, up: boolean, stack: number) => {
    for (const m of s.marks) {
      const col = s.columns.get(m.col)!;
      const y = up ? MID - 16 - m.n * STEP : MID + 6 + m.n * STEP;
      for (const i of itemsOf(m.a)) at.set(i.id, { x: m.x, y: y + 6 });
      if (m.n >= stack) continue;
      if (col.length > stack && m.n === stack - 1) {
        const rest = col.slice(stack - 1);
        const all = col.flatMap(itemsOf);
        dots.push(
          <button key={`n:${m.a.id}`} type="button" className={`rb-many dk-${up ? 'mail-in' : 'mail-out'}`} style={{ left: px(m.x), top: y - 2 }} {...l.mark(`col:${up ? 'in' : 'out'}:${m.col}`, all, `${col.length} ${up ? 'came in' : 'sent'} from ${l.clock(col[0]!.at)}`)}>
            +{rest.length}
          </button>,
        );
        continue;
      }
      const a = m.a;
      const items = itemsOf(a);
      const said = a.kind === 'said-in' || a.kind === 'said-out';
      const face = !!a.photo && !a.other;
      const more = !said && !up && (a.people ?? 0) > 1 ? (a.people ?? 0) - 1 : 0;
      const cls = `${said ? ` m-said${up ? '' : ' m-out'}` : ''}${a.channel ? ' m-chan' : ''}${a.outside ? ' m-ext' : ''}${a.other ? ' m-small' : ''}${face ? ' m-face' : ''}${a.alert || a.bot ? ' m-bell' : ''}${a.manager ? ' m-mgr' : ''}${a.important ? ' m-imp' : ''}${a.moved === 'deleted' || a.moved === 'archived' ? ' m-gone' : ''}`;
      const photo = face ? l.photos.get(a.photo!) : undefined;
      dots.push(
        <button key={a.id} type="button" className={`rb-dot dk-${a.kind}${cls}`} style={{ left: px(m.x), top: y }} {...l.mark(a.id, items, commsWord(a, items, up))}>
          {face ? photo ? <img src={photo} alt="" /> : <span aria-hidden="true">{initials(a.who[0] ?? '?')}</span> : (a.alert || a.bot) && up && !a.other ? <Icon name="bell" size={9} /> : a.channel ? <span aria-hidden="true">#</span> : null}
          {face ? <i className="rb-way" aria-hidden="true">{up ? '\u2193' : '\u2191'}</i> : null}
          {face && a.channel ? <i className="rb-hash" aria-hidden="true">#</i> : null}
          {a.manager ? <i className="rb-boss" aria-hidden="true" /> : null}
          {more ? <i className="rb-also" aria-hidden="true">+{more}</i> : items.length > 1 ? <i className="rb-also" aria-hidden="true">{items.length}</i> : null}
        </button>,
      );
    }
  };
  lay(came, true, IN_STACK);
  lay(sent, false, OUT_STACK);
  const arcs = outs.flatMap((o) => {
    const a = o.replyTo ? at.get(o.replyTo) : undefined;
    const b = at.get(o.id);
    return a && b && (o.kind === 'mail-out' || runOf.get(o.id)) ? [<path key={o.id} d={`M${a.x} ${a.y} C ${a.x} ${b.y}, ${b.x} ${a.y}, ${b.x} ${b.y - 6}`} />] : [];
  });
  return (
    <div className="rb-track rb-mail" style={{ width: px(l.width), height: MAIL_H }}>
      <i className="rb-mid" style={{ top: MID }} />
      {arcs.length ? (
        <svg className="rb-arcs" width={l.width} height={MAIL_H} aria-hidden="true">
          {arcs}
        </svg>
      ) : null}
      {dots}
    </div>
  );
}

/** How an ask stands: waiting, or how it came off the plate. */
const standing = (a: Activity): string => a.settled ?? 'open';

/** Asks that came within this many pixels of each other and stand the same draw as one span. */
const TOGETHER = 12;

/** The work lane's spans: asks that came together and stand the same fold into one, which opens them all. */
export function askSpans(asks: readonly Activity[], l: Pick<LaneIn, 'x' | 'min' | 'nowAt' | 'width'>): { items: Activity[]; left: number; right: number }[] {
  const groups: { items: Activity[]; at: number }[] = [];
  for (const a of [...asks].sort((p, q) => l.min(p.at) - l.min(q.at))) {
    const at = l.x(l.min(a.at));
    const g = groups.findLast((g) => standing(g.items[0]!) === standing(a) && at - g.at <= TOGETHER);
    if (g) g.items.push(a);
    else groups.push({ items: [a], at });
  }
  return groups.map(({ items, at: left }) => {
    const a = items[0]!;
    const end = a.settled ? Math.max(...items.map((b) => l.x(l.min(b.end ?? b.at)))) : l.nowAt !== undefined ? l.x(l.nowAt) : l.width;
    // A span too short to read takes the least width; near now it grows back, so nothing reaches past now.
    const w = a.settled ? ASK_DONE_W : ASK_WAIT_W;
    if (end - left >= w) return { items, left, right: end };
    const right = a.settled ? Math.min(left + w, l.nowAt !== undefined ? l.x(l.nowAt) : l.width) : end;
    return { items, left: Math.max(0, right - w), right: Math.max(w, right) };
  });
}

/** A lane's pins on the ribbon's axis, whole and none of them past now. */
const pinsOn = (things: readonly Activity[], kindOf: (a: Activity) => string, l: LaneIn): Pin[] => pinsOf(things.map((a) => ({ a, x: Math.max(PIN_BACK, l.x(l.min(a.at))) })), kindOf, PIN_ROOM, l.nowAt !== undefined ? l.x(l.nowAt) - PIN_BACK : undefined);

/** From the first of a pin's things to its last, in time order. */
const between = (items: readonly Activity[], l: LaneIn): string => `${l.clock(items[0]!.at)} to ${l.clock(items.at(-1)!.at)}`;

export function workLane({ asks, closes, l }: { readonly asks: readonly Activity[]; readonly closes: readonly Activity[]; readonly l: LaneIn }): ReactNode {
  const spans = askSpans(asks, l);
  const rows = rowsByPixels(spans.map((s) => ({ l: s.left, r: s.right })));
  const pinTop = 8 + rows.count * ASK_ROW;
  const pins = pinsOn(closes, () => 'closed', l);
  const height = pinTop + (closes.length ? 30 : 0) + (rows.count || closes.length ? 0 : 24);
  return (
    <div className="rb-track rb-work" style={{ width: px(l.width), height }}>
      {spans.map(({ items, left, right }, i) => {
        const a = items[0]!;
        const n = items.length;
        const sat = (a.settled ? Math.max(...items.map((b) => l.min(b.end ?? b.at) - l.min(b.at))) : (l.nowAt ?? 1440) - l.min(a.at));
        const one = sat < 1 ? (a.settled ? 'settled at once' : 'just came') : a.settled ? `sat ${minutesWord(sat)}` : l.nowAt !== undefined ? `waits ${minutesWord(sat)}` : 'still waits';
        const word = n === 1 ? one : a.settled ? `${n} ${a.settled}` : sat < 1 || l.nowAt === undefined ? `${n} still wait` : `${n} wait ${minutesWord(sat)}`;
        const said = n === 1 ? `${a.key ? `${a.key} ` : ''}${a.title} · came ${l.clock(a.at)}, ${a.settled ? `${a.settled} ${l.clock(a.end ?? a.at)}` : 'waits on you'}` : `${n} asks came ${l.clock(a.at)}${a.settled ? `, all ${a.settled}` : ', all wait on you'}`;
        return (
          <button key={a.id} type="button" className={`rb-ask ${a.settled ? `done s-${a.settled}` : 'open'}${n > 1 ? ' many' : ''}`} style={{ left: px(left), width: px(right - left), top: 8 + rows.rows[i]! * ASK_ROW }} {...l.mark(n === 1 ? a.id : `asks:${a.id}`, items, said)}>
            <span className="rb-aw">{word}</span>
            <span className="rb-end">
              <Icon name={a.settled === 'declined' ? 'close' : a.settled ? 'check' : 'inbox'} size={10} />
            </span>
          </button>
        );
      })}
      {pins.map(({ items, x }) => {
        const a = items[0]!;
        const n = items.length;
        return (
          <button key={a.id} type="button" className="rb-pin dk-closed" style={{ left: px(x), top: pinTop }} {...l.mark(n === 1 ? a.id : `closed:${a.id}`, items, n === 1 ? `Closed ${a.key ? `${a.key} ` : ''}${a.title}, ${l.clock(a.at)}` : `${n} closed, ${between(items, l)}`)}>
            <Icon name="check" size={12} />
            {n > 1 ? <b>{n}</b> : null}
          </button>
        );
      })}
    </div>
  );
}

/** The words a pin of things made says: the one thing, the one page made again and again, or how many. */
function madeWord(items: readonly Activity[], l: LaneIn): string {
  const a = items[0]!;
  const m = MADE[a.made ?? 'delivery'];
  if (items.length === 1) return `${m.word}: ${a.title}, ${l.clock(a.at)}`;
  const n = madeCount(items);
  return a.made !== 'journal' && items.every((b) => b.title === a.title) ? `${m.word} ${n} times: ${a.title}, ${between(items, l)}` : `${n} ${m.many}, ${between(items, l)}`;
}

export function madeLane({ made, l }: { readonly made: readonly Activity[]; readonly l: LaneIn }): ReactNode {
  return (
    <div className="rb-track rb-made" style={{ width: px(l.width) }}>
      {pinsOn(made, (a) => a.made ?? 'delivery', l).map(({ items, x }) => {
        const a = items[0]!;
        const n = madeCount(items);
        return (
          <button key={a.id} type="button" className="rb-pin dk-made" style={{ left: px(x), top: 7 }} {...l.mark(items.length === 1 ? a.id : `made:${a.id}`, items, madeWord(items, l))}>
            <Icon name={MADE[a.made ?? 'delivery'].icon} size={12} />
            {n > 1 ? <b>{n}</b> : null}
          </button>
        );
      })}
    </div>
  );
}

/** The runs the agents' lane draws, a few rows at most: one that needs the person takes a row before one that finished. */
/** A run of the day as the one lane reads it (VAN-5059 point 8). */
const laneRunOf = (a: Activity): LaneRun => ({ id: a.id, title: a.title, ...(a.key ? { key: a.key } : {}), ...(a.href ? { href: a.href } : {}), state: a.run ?? 'finished', start: a.at, end: a.end ?? a.at });

/** The day's runs placed on the one lane, on the day's own axis. */
export function runsOf(runs: readonly Activity[], l: Pick<LaneIn, 'x' | 'min'>): RunLaneLayout {
  return runLane(runs.map(laneRunOf), (at) => l.x(l.min(at)));
}

/** Gives a bar the drawer made the props a mark hands a button: its attributes, and its handlers, each called with the bar as its target. */
function bindMark(el: HTMLElement, props: Record<string, unknown>): void {
  for (const [name, v] of Object.entries(props)) {
    if (typeof v === 'function') el.addEventListener(name.slice(2).toLowerCase(), () => (v as (e: { currentTarget: HTMLElement }) => void)({ currentTarget: el }));
    else if (v !== undefined && v !== null) el.setAttribute(name, String(v));
  }
}

/** The Agents lane: how busy the agents were each minute (VANW-1378), over each run from its start to its end. */
export function agentsLane({ runs, of, pulse, l }: { readonly runs: RunLaneLayout; readonly of: readonly Activity[]; readonly pulse: readonly PulseBar[]; readonly l: LaneIn }): ReactNode {
  const byId = new Map(of.map((a) => [a.id, a]));
  // Each bar says what it opens now, while the ribbon is drawn, so the card it opens knows it.
  const props = new Map(runs.marks.map((m) => [m.run.id, l.mark(m.run.id, [byId.get(m.run.id)!], m.label)]));
  const bind = (el: HTMLElement, m: LaneMark): void => bindMark(el, props.get(m.run.id) ?? {});
  return (
    <div className="rb-track rb-runs" style={{ width: px(l.width) }}>
      {pulse.length ? pulseStrip({ bars: pulse, l }) : null}
      {runs.marks.length || !pulse.length ? <RunLane lane={runs} width={l.width} bind={bind} /> : null}
    </div>
  );
}
