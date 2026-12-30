/**
 * Your day's Comms lane: a dot for each mail that came, above the line, and
 * each sent, below it, a dashed arc from a reply to what it answers with
 * how long the answer took. A colleague's mail, in or sent, is their face,
 * ringed in its lane's color with an arrow for its way; a dot's ring, size,
 * and corners say where it came from or went and what became of it. A Teams
 * chat of more than one message is as long as it ran, with its count. A
 * mail the person still owes an answer trails a dashed line to now. The
 * lane is as tall as its busiest moment, and no taller.
 */
import type { ReactNode } from 'react';
import type { Activity } from '../../../hub/src/day/activity.ts';
import type { DayModel } from '../../../hub/src/day/model.ts';
import { saidRuns } from '../../../hub/src/day/fold.ts';
import { Icon } from '../kit/icon.tsx';
import { initials } from '../lib/people.ts';
import { minutesWord } from './day-bits.tsx';
import { px, takeRow, wide, type LaneIn, type Room } from './day-lane.ts';

/** The room above and below the line with one mark each way, and a mark's step up its stack. */
const SIDE = 25;
const STEP = 13;
/** How far a mark's top sits from the line, above it and below. */
const UP = 18;
const DOWN = 6;
/** The room a mark takes either side of its middle, and the least room between two on a row. */
const HALF = 11;
/** How far a mail or a chat keeps from the day's start, so a face is drawn whole. */
const FACE_BACK = 18;
/** The most marks a stack draws before the rest are a count. */
const IN_STACK = 3;
const OUT_STACK = 2;
/** What a chat's pill holds past its count: its face and its ends. */
const PILL = 30;

/** One mark of the lane: a mail, a chat's run of messages, or a few that share the last place of a stack. */
interface Mark {
  readonly a: Activity;
  readonly items: Activity[];
  readonly x: number;
  /** A chat's length, when it ran more than one message. */
  readonly pill?: number;
  readonly l: number;
  r: number;
  row: number;
  /** How many things it holds, when a stack ran out of room. */
  n: number;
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
    ? `${a.who[0] ?? 'Someone'}: ${a.title}${a.manager ? ', your manager' : ''}${a.alert ? ', an alert' : ''}${a.important ? ', important' : ''}${a.outside ? ', from outside' : ''}${a.moved ? `, ${a.moved}` : ''}${a.owed ? ', not answered yet' : ''}`
    : `To ${a.who.join(', ') || 'nobody named'}${more > a.who.length - 1 ? ` and ${more - a.who.length + 1} more` : ''}: ${a.title}${a.manager ? ', to your manager' : ''}${a.outside ? ', went outside' : ''}`;
}

/** Marks placed on one side of the line: each in the first place of its stack with room, and past the last one, counted there. */
function placed(all: readonly Activity[], l: LaneIn, stack: number): Mark[] {
  const at = (a: Activity): number => Math.max(FACE_BACK, l.x(l.min(a.at)));
  // A Teams chat is one mark for its run of messages, at its first; a mail is one mark of its own.
  const runs = saidRuns(all.filter((a) => a.kind === 'said-in' || a.kind === 'said-out'));
  const marks = [
    ...all.filter((a) => a.kind === 'mail-in' || a.kind === 'mail-out').map((a) => ({ a, items: [a], x: at(a), pill: undefined })),
    ...runs.map((r) => ({ a: r.items[0]!, items: [...r.items], x: at(r.items[0]!), pill: r.items.length > 1 ? Math.max(at(r.items.at(-1)!) - at(r.items[0]!) + 18, PILL + String(r.items.length).length * 7) : undefined })),
  ].sort((p, q) => p.x - q.x);
  const rows: Room[][] = [];
  const out: Mark[] = [];
  for (const { pill, ...m } of marks) {
    const left = m.x - HALF;
    const right = pill ? m.x - 9 + pill + 3 : m.x + HALF;
    const row = takeRow(rows, left, right, 0, stack);
    if (row !== undefined) {
      out.push({ ...m, l: left, r: right, row, n: 1, ...(pill ? { pill } : {}) });
      continue;
    }
    const last = out.findLast((o) => o.row === stack - 1)!;
    last.items.push(...m.items);
    last.n++;
  }
  return out;
}

/** The lane's line under its name: what still waits on an answer, else what came and went, and what the picks hid. */
export function commsSub(m: DayModel): ReactNode {
  const c = m.fold.counts;
  const hid = m.hidden.alerts + m.hidden.bots.reduce((n, b) => n + b.n, 0);
  return (
    <>
      {c.owed ? <b className="t-acc">{c.owed} not answered</b> : `${c.in + c.saidIn} in · ${c.out + c.saidOut} sent`}
      {hid ? ` · ${hid} hidden` : ''}
    </>
  );
}

/** The Comms lane: mail and Teams chats that came above the line, and what the person sent below it. */
export function commsLane({ ins, outs, l }: { readonly ins: readonly Activity[]; readonly outs: readonly Activity[]; readonly l: LaneIn }): ReactNode {
  const came = placed(ins, l, IN_STACK);
  const sent = placed(outs, l, OUT_STACK);
  const deep = (marks: readonly Mark[]): number => SIDE + STEP * Math.max(0, ...marks.map((m) => m.row));
  const mid = deep(came);
  const height = mid + deep(sent);
  const topOf = (m: Mark, up: boolean): number => (up ? mid - UP - m.row * STEP : mid + DOWN + m.row * STEP);
  const at = new Map<string, { x: number; y: number }>();
  const byId = new Map(ins.map((a) => [a.id, a]));
  const end = l.nowAt !== undefined ? l.x(l.nowAt) : l.width;
  const draw = (marks: readonly Mark[], up: boolean): ReactNode[] =>
    marks.map((m) => {
      const { a, items } = m;
      const y = topOf(m, up);
      for (const i of items) at.set(i.id, { x: m.x, y: y + 6 });
      if (m.n > 1)
        return (
          <button key={`n:${a.id}`} type="button" className={`rb-many dk-${up ? 'mail-in' : 'mail-out'}`} style={{ left: px(m.x), top: y - 2 }} {...l.mark(`many:${a.id}`, items, `${m.n} ${up ? 'came in' : 'sent'} from ${l.clock(a.at)}`)}>
            +{m.n}
          </button>
        );
      const said = a.kind === 'said-in' || a.kind === 'said-out';
      const face = !!a.photo && !a.other;
      const photo = face ? l.photos.get(a.photo!) : undefined;
      const boss = a.manager ? <i className="rb-boss" aria-hidden="true" /> : null;
      if (m.pill)
        return (
          <button key={a.id} type="button" className={`rb-talk dk-${a.kind}${a.outside ? ' m-ext' : ''}`} style={{ left: px(m.x - 9), top: y - 2, width: px(m.pill) }} {...l.mark(a.id, items, commsWord(a, items, up))}>
            <i className="rb-mf" aria-hidden="true">
              {photo ? <img src={photo} alt="" /> : a.channel ? '#' : a.bot ? <Icon name="bell" size={9} /> : initials(a.who[0] ?? '?')}
            </i>
            {items.length}
            {boss}
          </button>
        );
      const more = !said && !up && (a.people ?? 0) > 1 ? (a.people ?? 0) - 1 : 0;
      const cls = `${said ? ` m-said${up ? '' : ' m-out'}` : ''}${a.channel ? ' m-chan' : ''}${a.outside ? ' m-ext' : ''}${a.other ? ' m-small' : ''}${face ? ' m-face' : ''}${a.alert || a.bot ? ' m-bell' : ''}${a.manager ? ' m-mgr' : ''}${a.important ? ' m-imp' : ''}${a.moved === 'deleted' || a.moved === 'archived' ? ' m-gone' : ''}`;
      return (
        <button key={a.id} type="button" className={`rb-dot dk-${a.kind}${cls}`} style={{ left: px(m.x), top: y }} {...l.mark(a.id, items, commsWord(a, items, up))}>
          {face ? photo ? <img src={photo} alt="" /> : <span aria-hidden="true">{initials(a.who[0] ?? '?')}</span> : (a.alert || a.bot) && up && !a.other ? <Icon name="bell" size={9} /> : a.channel ? <span aria-hidden="true">#</span> : null}
          {face ? <i className="rb-way" aria-hidden="true">{up ? '\u2193' : '\u2191'}</i> : null}
          {face && a.channel ? <i className="rb-hash" aria-hidden="true">#</i> : null}
          {boss}
          {more ? <i className="rb-also" aria-hidden="true">+{more}</i> : null}
        </button>
      );
    });
  const dots = [...draw(came, true), ...draw(sent, false)];

  /** Words beside a mark, only where the next one on its row leaves them room. */
  const label = (marks: readonly Mark[], m: Mark, up: boolean, words: string, cls = '', from = m.r + 1): ReactNode => {
    const next = Math.min(l.width, ...marks.filter((o) => o !== m && o.row === m.row && o.l > m.l).map((o) => o.l));
    return from + wide(words) <= next ? (
      <span key={`l:${m.a.id}`} className={`rb-lab${cls}`} aria-hidden="true" style={{ left: px(from), top: topOf(m, up) - 2 }}>
        {words}
      </span>
    ) : null;
  };
  const trails = came.flatMap((m): ReactNode[] => {
    const owed = m.items.find((a) => a.owed);
    if (!owed || end <= m.r) return [];
    const waited = l.now ? (Date.parse(l.now) - Date.parse(owed.at)) / 60_000 : undefined;
    return [
      <i key={`t:${m.a.id}`} className="rb-owes" aria-hidden="true" style={{ left: px(m.r - 1), width: px(end - m.r + 1), top: topOf(m, true) + 6 }} />,
      label(came, m, true, waited === undefined || waited < 1 ? 'no reply yet' : `no reply yet, ${minutesWord(waited)}`, ' t-acc'),
    ];
  });
  const says = sent.map((m): ReactNode => {
    const { a } = m;
    if (a.kind !== 'mail-out' || m.n > 1) return null;
    const from = a.replyTo ? byId.get(a.replyTo) : undefined;
    // A mail to more than one person already carries their count beside it.
    const also = (a.people ?? 0) > 2 ? 18 : 0;
    if (from) return label(sent, m, false, `after ${minutesWord(Math.max(1, (Date.parse(a.at) - Date.parse(from.at)) / 60_000))}`, '', m.r + 1 + also);
    return a.photo || !a.who[0] ? null : label(sent, m, false, a.who[0], '', m.r + 1 + also);
  });
  const arcs = sent.flatMap((m) => {
    const o = m.items[0]!;
    const p = o.replyTo ? at.get(o.replyTo) : undefined;
    const q = at.get(o.id);
    return p && q ? [<path key={o.id} d={`M${p.x} ${p.y} C ${p.x} ${q.y}, ${q.x} ${p.y}, ${q.x} ${q.y - 6}`} />] : [];
  });
  return (
    <div className="rb-track rb-mail" style={{ width: px(l.width), height }}>
      <i className="rb-mid" style={{ top: mid }} />
      {arcs.length ? (
        <svg className="rb-arcs" width={l.width} height={height} aria-hidden="true">
          {arcs}
        </svg>
      ) : null}
      {trails}
      {dots}
      {says}
    </div>
  );
}
