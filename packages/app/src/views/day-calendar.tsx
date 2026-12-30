/**
 * Your day's Calendar lane: a strip of what the calendar says the person is
 * (out of office, busy, tentative) for each entry that is no meeting, and
 * under it each meeting and call, from its start to its end, led by the
 * faces of who it is with (never the person, whose calendar it is) and a
 * count of the rest. A face from outside the organization is ringed. A box
 * with room says its title; a shorter one shows only the faces. Between
 * meetings the free time is named, two that clash are striped where they
 * do, a meeting that owes its organizer an answer asks for it, and under
 * each one that began sits what came while the person talked.
 */
import type { ReactNode } from 'react';
import type { Activity } from '../../../hub/src/day/activity.ts';
import { Icon, type IconName } from '../kit/icon.tsx';
import { initials } from '../lib/people.ts';
import { rowsByPixels, type Stretch } from './day-axis.ts';
import { WORK_FROM, WORK_TO, isTalk } from './day-plot.ts';
import { APP, JOIN_EARLY_MIN, SHOW, calWord, minutesWord, plural, talkName } from './day-bits.tsx';
import { clear, px, wide, type LaneIn, type Room } from './day-lane.ts';

/** The calendar's strip, the lane's edge, and each meeting's row and box, in pixels. */
const STRIP_H = 24;
const EDGE = 4;
/** The lane with no meeting on it: one line, whatever its entries. */
const SLIM = 28;
const MEET_ROW = 47;
const MEET_H = 44;
/** The row under the last meetings, when only what came while the person talked is on it. */
const WHILE_ROW = 24;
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
/** The least free time worth a name, and the least two meetings overlap to clash, in minutes. */
const FREE_MIN = 30;
const CLASH_MIN = 5;
/** The room one count of what came while the person talked takes. */
const WHILE_W = 27;

/** Whether an entry holds the person's time. */
const holds = (a: Activity): boolean => !a.declined && a.show !== 'free' && a.show !== 'elsewhere';

/** The free stretches of the working hours between what holds the person's time, half an hour or more each; none on a day off, or with nothing booked. */
export function freeOf(cal: readonly Activity[], min: LaneIn['min']): Stretch[] {
  const held = cal.filter(holds);
  if (!held.some(isTalk) || held.some((a) => a.allDay)) return [];
  const out: Stretch[] = [];
  let at = WORK_FROM;
  for (const s of held.map((a) => ({ from: min(a.at), to: min(a.end ?? a.at) })).sort((p, q) => p.from - q.from)) {
    if (Math.min(s.from, WORK_TO) - at >= FREE_MIN) out.push({ from: at, to: Math.min(s.from, WORK_TO) });
    at = Math.max(at, s.to);
  }
  if (WORK_TO - at >= FREE_MIN) out.push({ from: at, to: WORK_TO });
  return out;
}

/** The lane's line under its name: how much of the working day is free. */
export function calendarSub(cal: readonly Activity[], l: LaneIn): ReactNode {
  const free = freeOf(cal, l.min).reduce((n, s) => n + s.to - s.from, 0);
  if (free) return <><b>{minutesWord(free)}</b> free</>;
  const talks = cal.filter(isTalk).length;
  return talks ? plural(talks, 'meeting') : 'nothing booked';
}

/** What came while a meeting ran, up to now: mail, asks, and agents' work that ended. */
function duringOf(a: Activity, acts: readonly Activity[], now: string | undefined): readonly (readonly [IconName, string, readonly Activity[]])[] {
  const from = Date.parse(a.at);
  const to = Math.min(Date.parse(a.end ?? a.at), now ? Date.parse(now) : Infinity);
  const within = (at: string): boolean => Date.parse(at) >= from && Date.parse(at) < to;
  const all = [
    ['mail', 'mail', acts.filter((o) => o.kind === 'mail-in' && within(o.at))],
    ['inbox', 'ask', acts.filter((o) => o.kind === 'asked' && within(o.at))],
    ['bot', 'finished run', acts.filter((o) => o.kind === 'run' && !o.job && o.run === 'finished' && within(o.end ?? o.at))],
  ] as const;
  return all.filter(([, , got]) => got.length);
}

export function calendarLane({ cal, acts, l }: { readonly cal: readonly Activity[]; readonly acts: readonly Activity[]; readonly l: LaneIn }): ReactNode {
  const entries = cal.filter((a) => a.kind === 'entry').sort((p, q) => l.min(q.end ?? q.at) - l.min(q.at) - (l.min(p.end ?? p.at) - l.min(p.at)));
  const drawn = cal
    .filter(isTalk)
    .map((a) => {
      const from = l.min(a.at);
      const to = l.min(a.end ?? a.at);
      const left = l.x(from);
      const soon = !!a.join && l.nowAt !== undefined && from - l.nowAt <= JOIN_EARLY_MIN && to > l.nowAt;
      return { a, from, to, l: left, r: left + Math.max(l.x(to) - left - MEET_GAP, MEET_MIN), soon };
    })
    .sort((p, q) => p.l - q.l);
  const placed = rowsByPixels(drawn, MEET_GAP);
  const talks = drawn.map((t, i) => ({ ...t, row: placed.rows[i]! }));
  const top = EDGE + (entries.length ? STRIP_H : 0);
  const rowTop = (k: number): number => top + k * MEET_ROW;
  /** What each row of meetings already holds, so no words are drawn over a box. */
  const taken = (k: number): Room[] => talks.filter((t) => t.row === k).map((t) => ({ l: t.l, r: t.r }));

  // Two the person sits in at once: the stretch they share, over every row it crosses.
  const clashes: { from: number; to: number; rows: number[] }[] = [];
  const sat = talks.filter((t) => holds(t.a));
  for (const [i, p] of sat.entries())
    for (const q of sat.slice(i + 1)) {
      const from = Math.max(p.from, q.from);
      const to = Math.min(p.to, q.to);
      if (to - from < CLASH_MIN) continue;
      const last = clashes.at(-1);
      if (last && from < last.to) {
        last.from = Math.min(last.from, from);
        last.to = Math.max(last.to, to);
        last.rows.push(p.row, q.row);
      } else clashes.push({ from, to, rows: [p.row, q.row] });
    }

  const chips: { id: string; l: number; row: number; body: ReturnType<typeof duringOf>; a: Activity }[] = [];
  for (const t of talks) {
    if (l.nowAt !== undefined && t.from >= l.nowAt) continue;
    const body = duringOf(t.a, acts, l.now);
    const w = body.length * WHILE_W + 6;
    const row = t.row + 1;
    if (body.length && clear([...taken(row), ...chips.filter((c) => c.row === row).map((c) => ({ l: c.l, r: c.l + c.body.length * WHILE_W + 10 }))], t.l, t.l + w)) chips.push({ id: `while:${t.a.id}`, l: t.l, row, body, a: t.a });
  }
  const under = chips.some((c) => c.row >= placed.count);
  const height = talks.length ? rowTop(placed.count) + (under ? WHILE_ROW : 0) : SLIM;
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
      {freeOf(cal, l.min).map((s) => {
        const left = l.x(s.from) + 4;
        const w = l.x(s.to) - left - 8;
        const words = `${minutesWord(s.to - s.from)} free`;
        return w >= wide(words) && clear(taken(0), left, left + w) ? (
          <span key={s.from} className="rb-free" style={{ left: px(left), width: px(w), top: top + 10 }}>
            {words}
          </span>
        ) : null;
      })}
      {talks.map(({ a, l: left, r: right, row, soon, to }) => {
        const later = l.nowAt !== undefined && l.min(a.at) > l.nowAt;
        const owes = !!a.unanswered && (l.nowAt === undefined || to > l.nowAt);
        const outside = a.guests?.n ?? 0;
        const where = a.kind === 'call' ? minutesWord(l.min(a.end ?? a.at) - l.min(a.at)) : outside ? `${outside} outside` : `${a.joins ? APP[a.joins] : 'In person'}${a.show === 'tentative' ? ' · Tentative' : ''}`;
        const w = right - left;
        const wideBox = w >= TITLE_AT;
        const lines = w >= LINES_AT;
        const faces = a.who.length > 0;
        const times = `${bare(l.clock(a.at))} to ${bare(l.clock(a.end ?? a.at))}`;
        return (
          <button
            key={a.id}
            type="button"
            className={`rb-ev dk-${a.kind}${later ? ' later' : ''}${a.show === 'tentative' ? ' tent' : ''}${owes ? ' owes' : ''}${wideBox ? '' : lines ? ' mid' : ' tiny'}`}
            style={{ left: px(left), width: px(w), top: rowTop(row) }}
            {...l.mark(a.id, [a], `${calWord(a)}: ${talkName(a)}, ${l.clock(a.at)} to ${l.clock(a.end ?? a.at)}, ${where}${owes ? ', you have not answered the invite' : ''}`)}
          >
            <span className="rb-r1">
              {faces ? <Faces a={a} room={wideBox ? Math.min(w / 2, FACES_ROOM) : w - (lines ? FACES_PAD : FACE_PAD)} photos={l.photos} /> : <Icon name={a.kind === 'call' ? 'phone' : 'video'} size={13} />}
              {wideBox || (!faces && lines) ? <span className="rb-et">{talkName(a)}</span> : null}
              {soon && wideBox ? <span className="rb-join">Join</span> : null}
              {a.transcript === 'ready' && wideBox ? (
                <span className="rb-tx" title="Transcript ready">
                  <Icon name="quote" size={10} />
                </span>
              ) : null}
            </span>
            {!lines ? null : owes ? (
              <span className="rb-r2">
                <em className="rb-reply">Reply?</em>
              </span>
            ) : wideBox ? (
              <span className="rb-r2">
                {times} · {where}
              </span>
            ) : (
              <span className="rb-r2">{soon ? <span className="rb-join">Join</span> : times}</span>
            )}
          </button>
        );
      })}
      {clashes.map((c) => {
        const first = Math.min(...c.rows);
        const left = l.x(c.from);
        const w = Math.max(4, l.x(c.to) - left - MEET_GAP);
        const words = `${minutesWord(c.to - c.from)} clash`;
        const at = l.x(c.to) + 4;
        const row = [...new Set(c.rows)].sort((p, q) => p - q).find((k) => clear(taken(k), at, at + wide(words)));
        return [
          <i key={`c${c.from}`} className="rb-clash" aria-hidden="true" style={{ left: px(left), width: px(w), top: rowTop(first), height: rowTop(Math.max(...c.rows)) + MEET_H - rowTop(first) }} />,
          row === undefined || at + wide(words) > l.width ? null : (
            <span key={`w${c.from}`} className="rb-clw" style={{ left: px(at), top: rowTop(row) + 13 }}>
              {words}
            </span>
          ),
        ];
      })}
      {chips.map((c) => (
        <button key={c.id} type="button" className="rb-while-n" style={{ left: px(c.l), top: rowTop(c.row) + 1 }} {...l.mark(c.id, c.body.flatMap(([, , got]) => got), `While ${talkName(c.a)} ran: ${c.body.map(([, word, got]) => (word === 'mail' ? `${got.length} mail` : plural(got.length, word))).join(', ')}`, 'loose')}>
          {c.body.map(([icon, , got]) => (
            <span key={icon}>
              <Icon name={icon} size={10} />
              {got.length}
            </span>
          ))}
        </button>
      ))}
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
          <i key={i} className={`rb-mf${a.guests?.names.includes(name) ? ' out' : ''}`} aria-hidden="true">
            {photo ? <img src={photo} alt="" /> : initials(name)}
          </i>
        );
      })}
      {all > k && fits(k) ? <span className="rb-more">+{all - k}</span> : null}
    </span>
  );
}
