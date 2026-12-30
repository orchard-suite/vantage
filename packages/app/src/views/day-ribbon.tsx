/**
 * Your day's ribbon: the day on an elastic axis (`day-axis.ts`) that fills
 * its box, so the hours that held something or hold now share the width,
 * and a stretch with nothing in it, gone or still to come, folds to a
 * sliver or into the cap at its end of the day, which a press opens. Its
 * lanes, each a file of its own (`day-lane.ts` names them) and drawn only
 * while a connected source fills it: Calendar, Comms (mail and Teams),
 * Calls for a person who answers or runs a call queue, Work, Made for you,
 * and Agents. Each lane's name carries a line of what needs the person and
 * a small filter that opens what the lane shows (`day-lanes.tsx`).
 * Over it one strip, drawn by the widget (`strip`): the day's name and
 * controls, and between them, on today, what is on now and next and what
 * came since the person last looked (`day-now.tsx`), then the key
 * (`day-key.tsx`). A press on a mark opens its card over the ribbon at the
 * mark (`day-pop.tsx`). The strip opens on now, or on the working day of a
 * past day; when now scrolls out of view, a button brings it back.
 */
import { Fragment, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import type { Activity } from '../../../hub/src/day/activity.ts';
import type { DayModel } from '../../../hub/src/day/model.ts';
import { COMMS } from '../../../hub/src/day/activity.ts';
import { onRow, type DayLanes, type LaneName } from '../../../hub/src/day/lanes.ts';
import { Icon, type IconName } from '../kit/icon.tsx';
import { axisOf, type Seg, type Stretch, type Widths } from './day-axis.ts';
import { WORK_FROM, activityOf, hourWord, isTalk, minutesIn } from './day-plot.ts';
import type { LaneIn, MarkOf } from './day-lane.ts';
import { calendarLane, calendarSub } from './day-calendar.tsx';
import { commsLane, commsSub } from './day-comms.tsx';
import { callsLane, callsSub, queueLane } from './day-calls.tsx';
import { workLane, workSub } from './day-work.tsx';
import { madeLane, madeSub } from './day-made.tsx';
import { agentsLane, agentsSub } from './day-agents.tsx';
import { Key } from './day-key.tsx';
import { Pop, type Picked } from './day-pop.tsx';
import { NowNext, Since } from './day-now.tsx';
import { clockOf, plural } from './day-bits.tsx';
import { LaneButton, LanePop } from './day-lanes.tsx';
import { usePhotos } from './day-photos.ts';
import { CalendarBrief, SlimName, briefOf, agentsSlim, calendarSlim, callsSlim, commsSlim, madeSlim, workSlim } from './day-slim.tsx';

/** Each stretch's width on a desk and on a phone, in pixels. A desk's least hour is narrow enough that a whole day of busy hours fits the page. */
const WIDE: Widths = { least: 48, most: 480, open: 120, fold: 26, cap: 64 };
const NARROW: Widths = { least: 120, most: 240, open: 88, fold: 24, cap: 72 };
/** The least width an hour says its time in. */
const HOUR_ROOM = 48;
/** Below this box width the ribbon draws its narrow widths and an icon for each lane's name. */
const NARROW_AT = 700;
/** The now label's room, in pixels: an hour label it would cover is left out. */
const NOW_ROOM = 70;
/** How far into the visible strip now sits when the ribbon opens on it. */
const NOW_AT = 0.6;

/** From this minute the cap after work is the evening's. */
const EVENING = 17 * 60;

type Tip = { readonly el: HTMLElement; readonly text: string };

/** A lane's name, with what needs the person on the line under it. */
function Name({ icon, k, name, sub, filter, fold, one }: { readonly icon: IconName; readonly k: string; readonly name: string; readonly sub: ReactNode; readonly filter?: ReactNode; readonly fold?: (() => void) | undefined; readonly one?: boolean }) {
  return (
    <div className={`rb-name dk-${k}${one ? ' rb-one' : ''}`}>
      <div className="rb-nm">
        <b title={name}>
          {fold ? (
            <button type="button" className="rb-tog" aria-expanded aria-label={`Make ${name} slim`} title={`Make ${name} slim`} onClick={fold}>
              <Icon name="chevron" size={10} />
            </button>
          ) : (
            <i className="rb-tog" />
          )}
          <Icon name={icon} size={13} />
          <span>{name}</span>
        </b>
        <span className="rb-n">{sub}</span>
      </div>
      {filter}
    </div>
  );
}

/** What a cap folds: the night and the evening, or more of the day when its first or last hours hold nothing. */
const capWord = (s: Seg): string => (s.side === 'before' ? (s.to <= WORK_FROM ? 'Night' : 'Earlier') : s.from >= EVENING ? 'Evening' : 'Later');

/**
 * `strip` draws the line over the ribbon from its two parts: on today, what
 * is on now and what came since the person looked; and the key.
 */
export function Ribbon({ m, now, since, read, pick, fold, strip }: { readonly m: DayModel; readonly now: string | undefined; readonly since: string | undefined; readonly read: (a: Activity) => void; readonly pick?: (lanes: DayLanes) => void; readonly fold: (slim: readonly LaneName[]) => void; readonly strip: (now: ReactNode, key: ReactNode) => ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const [picked, setPicked] = useState<Omit<Picked, 'items'> | null>(null);
  const [tip, setTip] = useState<Tip | null>(null);
  /** The folded stretches the person pressed open. */
  const [open, setOpen] = useState<readonly Stretch[]>([]);
  const [boxW, setBoxW] = useState(0);
  const [room, setRoom] = useState(0);
  const narrow = boxW > 0 && boxW < NARROW_AT;
  const [tick, setTick] = useState(0);
  const [away, setAway] = useState<'before' | 'after' | undefined>();
  const [filter, setFilter] = useState<{ readonly lane: LaneName; readonly el: HTMLElement } | null>(null);
  const clock = clockOf(m.zone, true);
  const min = minutesIn(m.day, m.zone);
  const acts = [...activityOf(m.fold.chapters), ...m.fold.beside];
  const of = (...kinds: readonly Activity['kind'][]) => acts.filter((a) => kinds.includes(a.kind));
  const cal = of('meeting', 'call', 'entry');
  const photos = usePhotos([...of('meeting'), ...of(...COMMS)]);
  const nowAt = now ? min(now) : undefined;
  const onDay = new Intl.DateTimeFormat('en-CA', { timeZone: m.zone });
  const early = (at: string): boolean => onDay.format(new Date(at)) < m.day;
  const own = acts.filter((a) => isTalk(a) || a.kind === 'mail-out' || a.kind === 'closed' || a.phone?.how === 'took').flatMap((a) => [min(a.at), min(a.end ?? a.at)]);
  const axis = axisOf({
    // An hour opens for what came in it, or was settled in it. What came before the day began opens none, and neither does what is only due.
    points: acts.filter((a) => a.kind !== 'entry' && a.kind !== 'run' && !a.due).flatMap((a) => [a.at, ...(a.kind === 'asked' && a.settled && a.end ? [a.end] : [])]).filter((at) => !early(at)).map(min),
    spans: acts.filter(isTalk).map((a) => [min(a.at), min(a.end ?? a.at)] as const),
    plans: cal.filter((a) => a.kind === 'entry' && !a.allDay && a.show !== 'free').map((a) => min(a.at)),
    own,
    agents: acts.filter((a) => a.kind === 'run' && !a.job).flatMap((a) => [a.at, ...(a.end ? [a.end] : [])]).filter((at) => !early(at)).map(min),
    ...(nowAt !== undefined ? { now: nowAt } : {}),
    widths: narrow ? NARROW : WIDE,
    room,
    open,
  });
  const opens = new Map<string, readonly Activity[]>();
  const owner = new Map<string, string>();
  const mark: MarkOf = (id, items, label, loose) => {
    opens.set(id, items);
    if (!loose) for (const a of items) if (!owner.has(a.id)) owner.set(a.id, id);
    return {
      'data-mark': id,
      'aria-label': label,
      'aria-expanded': picked?.id === id,
      onPointerEnter: (e: { currentTarget: HTMLElement }) => setTip({ el: e.currentTarget, text: label }),
      onPointerLeave: () => setTip(null),
      onFocus: (e: { currentTarget: HTMLElement }) => setTip({ el: e.currentTarget, text: label }),
      onBlur: () => setTip(null),
      onClick: (e: { currentTarget: HTMLElement }) => {
        // The element is read now: the event lets go of it before the state's update runs.
        const el = e.currentTarget;
        setTip(null);
        setPicked((p) => (p?.id === id ? null : { id, el }));
      },
    };
  };
  const dateIn = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: m.zone });
  const weekdayIn = new Intl.DateTimeFormat('en-US', { weekday: 'short', timeZone: m.zone });
  const l: LaneIn = { x: axis.x, min, nowAt, now, width: axis.width, mark, clock, date: (at) => dateIn.format(new Date(at)), weekday: (at) => weekdayIn.format(new Date(at)), early, photos };
  const sees = (...kinds: readonly Activity['kind'][]) => kinds.some((k) => m.sees.includes(k));
  const nowPx = nowAt !== undefined ? axis.x(nowAt) : undefined;

  // The axis fills the box beside the lanes' names, and a phone draws narrower hours.
  useLayoutEffect(() => {
    const b = box.current;
    if (!b) return;
    const look = (): void => setBoxW(b.clientWidth);
    look();
    if (typeof ResizeObserver === 'undefined') return;
    const o = new ResizeObserver(look);
    o.observe(b);
    return () => o.disconnect();
  }, []);

  useLayoutEffect(() => {
    const s = scroller.current;
    // A pixel less than the room: a box between two pixels never makes the strip scroll.
    if (s) setRoom(Math.max(0, s.clientWidth - (s.querySelector<HTMLElement>('.rb-name')?.offsetWidth ?? 0) - 1));
  }, [boxW, narrow]);

  const toNow = (s: HTMLElement): number => {
    const name = s.querySelector<HTMLElement>('.rb-name')?.offsetWidth ?? 0;
    return nowPx !== undefined ? nowPx - (s.clientWidth - name) * NOW_AT : (axis.segs.find((g) => g.kind !== 'cap')?.x ?? 0) - 12;
  };
  // Each day opens where it matters: today on now, a past day on its working day. It keeps that place as the day's
  // later reads widen the strip, until the person moves it themselves; the read each minute never scrolls it back.
  const moved = useRef(false);
  useLayoutEffect(() => {
    moved.current = false;
    setPicked(null);
    setOpen([]);
  }, [m.day]);
  useLayoutEffect(() => {
    const s = scroller.current;
    if (!s || moved.current) return;
    s.scrollLeft = toNow(s);
  }, [m.day, narrow, axis.width]);
  useEffect(() => {
    const s = scroller.current;
    if (!s) return;
    const mine = (): void => {
      moved.current = true;
    };
    s.addEventListener('wheel', mine, { passive: true });
    s.addEventListener('pointerdown', mine, { passive: true });
    s.addEventListener('keydown', mine);
    return () => {
      s.removeEventListener('wheel', mine);
      s.removeEventListener('pointerdown', mine);
      s.removeEventListener('keydown', mine);
    };
  }, []);

  // Scrolling moves an open card with its mark, and says which side now has gone to.
  useEffect(() => {
    const s = scroller.current;
    if (!s) return;
    let frame = 0;
    const look = (): void => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const name = s.querySelector<HTMLElement>('.rb-name')?.offsetWidth ?? 0;
        const from = s.scrollLeft;
        const to = from + s.clientWidth - name;
        setAway(nowPx === undefined ? undefined : nowPx < from + 8 ? 'before' : nowPx > to - 8 ? 'after' : undefined);
        setTick((n) => n + 1);
      });
    };
    look();
    s.addEventListener('scroll', look, { passive: true });
    window.addEventListener('resize', look);
    return () => {
      cancelAnimationFrame(frame);
      s.removeEventListener('scroll', look);
      window.removeEventListener('resize', look);
    };
  }, [nowPx]);

  // An open card closes on Escape, which hands focus back to its mark, and on a press outside it and every mark.
  useEffect(() => {
    if (!picked) return;
    const key = (e: KeyboardEvent): void => {
      if (e.key !== 'Escape') return;
      picked.el.focus();
      setPicked(null);
    };
    const down = (e: PointerEvent): void => {
      const t = e.target as Element | null;
      if (!t?.closest?.('.rb-pop') && !t?.closest?.('[data-mark]')) setPicked(null);
    };
    document.addEventListener('keydown', key);
    document.addEventListener('pointerdown', down);
    return () => {
      document.removeEventListener('keydown', key);
      document.removeEventListener('pointerdown', down);
    };
  }, [picked]);

  // A lane's filter closes on Escape, which hands focus back to its button, and on a press outside it.
  useEffect(() => {
    if (!filter) return;
    const key = (e: KeyboardEvent): void => {
      if (e.key !== 'Escape') return;
      filter.el.focus();
      setFilter(null);
    };
    const down = (e: PointerEvent): void => {
      const t = e.target as Element | null;
      if (!t?.closest?.('.lf-pop') && !filter.el.contains(t)) setFilter(null);
    };
    document.addEventListener('keydown', key);
    document.addEventListener('pointerdown', down);
    return () => {
      document.removeEventListener('keydown', key);
      document.removeEventListener('pointerdown', down);
    };
  }, [filter]);
  const filterOf = (lane: LaneName): ReactNode =>
    pick ? (
      <LaneButton
        lanes={m.lanes}
        lane={lane}
        open={filter?.lane === lane}
        onOpen={(el) => {
          setPicked(null);
          setFilter((f) => (f?.lane === lane ? null : { lane, el }));
        }}
      />
    ) : null;

  /** Opens the mark that holds a thing, scrolled into view first. */
  const openThing = (id: string): void => {
    const s = scroller.current;
    // What no mark of its own shows, such as a run past the lane's last row, opens where a count holds it.
    const at = owner.get(id) ?? [...opens].find(([, items]) => items.some((a) => a.id === id))?.[0];
    const el = at ? s?.querySelector<HTMLElement>(`[data-mark="${CSS.escape(at)}"]`) : null;
    if (!s || !at || !el) return;
    const name = s.querySelector<HTMLElement>('.rb-name')?.offsetWidth ?? 0;
    const r = el.getBoundingClientRect();
    const b = s.getBoundingClientRect();
    if (r.left < b.left + name || r.right > b.right) s.scrollLeft += r.left - b.left - name - (s.clientWidth - name) / 3;
    setPicked({ id: at, el });
  };
  const back = (): void => {
    const s = scroller.current;
    if (s) s.scrollTo({ left: toNow(s), behavior: 'smooth' });
  };

  // Each lane and the line under its name are drawn here, before the card, so every mark has said what it opens.
  const asks = sees('asked') ? of('asked') : [];
  const closes = of('closed');
  const made = of('made');
  const runs = of('run');
  const calls = of('phone');
  const mine = calls.filter((a) => onRow(a, m.lanes));
  const queues = m.lanes.calls.queues ? m.lines.filter((q) => q.owned).map((q) => ({ ...q, calls: calls.filter((a) => a.phone!.line === q.id) })).filter((q) => q.calls.length) : [];
  const phones = [...new Map([...mine, ...queues.flatMap((q) => q.calls)].map((a) => [a.id, a])).values()];
  const comms = of(...COMMS);
  /** A lane with nothing to tell, or a calendar with no meeting, is one line by itself. */
  const quiet: Readonly<Record<LaneName, boolean>> = { calendar: !cal.some(isTalk), comms: !comms.length, calls: !phones.length, work: !asks.length && !closes.length, made: !made.length, agents: !runs.length && !m.pulse?.bins.length };
  const slender = (lane: LaneName): boolean => quiet[lane] || m.slim.includes(lane);
  const rows: { readonly key: string; readonly icon: IconName; readonly k: string; readonly name: string; readonly sub: ReactNode; readonly lane?: LaneName; readonly body: ReactNode }[] = [];
  /** One lane's row, at the height the person keeps it: `slim` and `full` draw only the one that shows, so every mark on the page is one that opens. */
  const row = (lane: LaneName, icon: IconName, k: string, name: string, slim: () => ReactNode, full: () => ReactNode, sub: ReactNode, brief: ReactNode): void => {
    const one = slender(lane);
    rows.push({ key: lane, icon, k, name, lane, sub: one ? brief : sub, body: one ? slim() : full() });
  };
  if (sees('meeting', 'call', 'entry')) row('calendar', 'calendar', 'meeting', 'Calendar', () => calendarSlim({ cal, l }), () => calendarLane({ cal, acts, l }), calendarSub(cal, l), <CalendarBrief cal={cal} l={l} />);
  if (sees(...COMMS)) row('comms', 'inbox', 'mail-in', 'Comms', () => commsSlim({ all: comms, l }), () => commsLane({ ins: of('mail-in', 'said-in'), outs: of('mail-out', 'said-out'), l }), commsSub(m), briefOf('comms', comms));
  const answers = m.lines.some((q) => q.mine) || mine.length > 0;
  // Folded, the person's own calls and every queue they run share one line; one whose queues were all quiet keeps the lane's name and its filter.
  if (slender('calls') ? m.lines.length || answers : answers) row('calls', 'phone', 'phone', 'Calls', () => callsSlim({ calls: phones, l }), () => callsLane({ calls: mine, l }), callsSub(mine, true), !phones.length && !answers && !m.lanes.calls.queues ? 'hidden' : briefOf('calls', phones));
  if (!slender('calls')) queues.forEach((q, i) => rows.push({ key: `queue:${q.id}`, icon: 'phone', k: 'phone', name: q.name, sub: callsSub(q.calls, false), ...(!answers && !i ? { lane: 'calls' as const } : {}), body: queueLane({ id: q.id, calls: q.calls, l }) }));
  row('work', 'check', 'closed', 'Work', () => workSlim({ asks, closes, l }), () => workLane({ asks, closes, l }), workSub(asks, closes), briefOf('work', [...asks, ...closes]));
  if (sees('made')) row('made', 'bulb', 'made', 'Made for you', () => madeSlim({ made, l }), () => madeLane({ made, l }), madeSub(made), madeSub(made));
  if (sees('run') || m.pulse?.bins.length) row('agents', 'bot', 'run', 'Agents', () => agentsSlim({ runs, pulse: m.pulse, l }), () => agentsLane({ runs, made, pulse: m.pulse, l }), agentsSub(runs, l), briefOf('agents', runs));
  /** The drawn lanes the person can fold; a quiet one is a line already. */
  const folds = rows.flatMap((r) => (r.lane && !quiet[r.lane] ? [r.lane] : []));
  const flip = (lane: LaneName) => (): void => fold(m.slim.includes(lane) ? m.slim.filter((x) => x !== lane) : [...m.slim, lane]);
  const allSlim = folds.length > 0 && folds.every((x) => m.slim.includes(x));
  const items = picked ? opens.get(picked.id) : undefined;
  const all = new Map(acts.map((a) => [a.id, a]));
  const just = m.today && m.fold.justEnded ? all.get(m.fold.justEnded) : undefined;
  const hourLabel = (x: number): boolean => nowPx === undefined || x > nowPx + NOW_ROOM || x + NOW_ROOM / 2 < nowPx - NOW_ROOM / 2;
  return (
    <div className={`rb-box${narrow ? ' narrow' : ''}`} ref={box}>
      {strip(
        m.today && now ? (
          <span className="rb-head">
            <NowNext cal={cal} seen={m.own || sees('meeting', 'call', 'entry')} just={just} now={now} clock={clock} open={openThing} read={read} />
            {since ? <Since since={since} acts={acts} clock={clock} open={openThing} /> : null}
          </span>
        ) : null,
        <>
          {folds.length ? (
            <button type="button" className="rb-allt" onClick={() => fold(allSlim ? m.slim.filter((x) => !folds.includes(x)) : [...new Set([...m.slim, ...folds])])}>
              {allSlim ? 'Open all' : 'Slim all'}
            </button>
          ) : null}
          <Key calls={m.lines.length > 0} />
        </>,
      )}
      <div className="rb-scroll" ref={scroller}>
        <div className="rb-grid" style={{ width: `calc(var(--name) + ${axis.width}px)` }}>
          <div className="rb-bg" aria-hidden="true" style={{ width: axis.width }}>
            {axis.segs.map((s) => (
              <i key={s.from} className={`rb-seg g-${s.kind}${s.from % 60 ? ' part' : ''}`} style={{ left: s.x, width: s.w }} />
            ))}
            {since && nowAt !== undefined && min(since) < nowAt ? <i className="rb-wash" style={{ left: axis.x(min(since)), width: axis.x(nowAt) - axis.x(min(since)) }} /> : null}
            {nowPx !== undefined ? <i className="rb-now" style={{ left: nowPx }} /> : null}
          </div>
          <div className="rb-name rb-corner">
            {away ? (
              <button type="button" className="rb-back" aria-label="Back to now" onClick={back}>
                {away === 'before' ? <Icon name="left" size={12} /> : null}
                Now
                {away === 'after' ? <Icon name="right" size={12} /> : null}
              </button>
            ) : null}
          </div>
          <div className="rb-track rb-axis" style={{ width: axis.width }}>
            {axis.segs.map((s) => {
              if (s.kind === 'cap' || s.kind === 'fold') {
                const n = acts.filter((a) => min(a.at) >= s.from && min(a.at) < s.to && a.kind !== 'entry' && !a.due && !early(a.at)).length;
                const span = `${hourWord(s.from / 60)} to ${hourWord(s.to / 60)}`;
                const holds = n ? plural(n, 'thing') : 'quiet';
                return (
                  <button key={s.from} type="button" className={`rb-cap${s.kind === 'fold' ? ' sliver' : ''}`} style={{ left: s.x, width: s.w }} aria-label={`Open ${span}, ${holds}`} title={`${span}, ${holds}`} onClick={() => setOpen((o) => [...o, { from: s.from, to: s.to }])}>
                    {s.kind === 'cap' ? (
                      <>
                        <span>{capWord(s)}</span>
                        <em>{holds}</em>
                      </>
                    ) : (
                      <Icon name="more" size={12} />
                    )}
                  </button>
                );
              }
              return s.from % 60 === 0 && s.w >= HOUR_ROOM && hourLabel(s.x) ? (
                <span key={s.from} className={`rb-hl${s.kind === 'open' ? ' dim' : ''}`} style={{ left: s.x }}>
                  {hourWord(s.from / 60)}
                </span>
              ) : null;
            })}
            {open.map((o) => (
              <button key={o.from} type="button" className="rb-fold" style={{ left: axis.x(o.from) + 2 }} onClick={() => setOpen((all) => all.filter((x) => x !== o))}>
                <Icon name="shrink" size={11} />
                Fold
              </button>
            ))}
            {nowPx !== undefined && now ? (
              <span className="rb-nowl" style={{ left: nowPx }}>
                Now {clockOf(m.zone)(now)}
              </span>
            ) : null}
          </div>
          {rows.map((r) => (
            <Fragment key={r.key}>
              {r.lane && !quiet[r.lane] && slender(r.lane) ? <SlimName icon={r.icon} k={r.k} name={r.name} sub={r.sub} open={flip(r.lane)} /> : <Name icon={r.icon} k={r.k} name={r.name} sub={r.sub} filter={r.lane ? filterOf(r.lane) : null} one={!!r.lane && quiet[r.lane]} fold={r.lane && !quiet[r.lane] ? flip(r.lane) : undefined} />}
              {r.body}
            </Fragment>
          ))}
        </div>
      </div>
      {tip && box.current ? <TipAt box={box.current} tip={tip} /> : null}
      {filter && pick && box.current ? <LanePop box={box.current} el={filter.el} lane={filter.lane} m={m} set={pick} close={() => setFilter(null)} /> : null}
      {picked && items && box.current ? <Pop box={box.current} p={{ ...picked, items }} m={m} now={now} read={read} all={all} close={() => setPicked(null)} tick={tick} /> : null}
    </div>
  );
}

function TipAt({ box, tip }: { readonly box: HTMLElement; readonly tip: Tip }) {
  const b = box.getBoundingClientRect();
  const r = tip.el.getBoundingClientRect();
  return (
    <div className="rb-tip" aria-hidden="true" style={{ left: Math.max(8, Math.min(b.width - 8, r.left + r.width / 2 - b.left)), top: r.top - b.top - 6 }}>
      {tip.text}
    </div>
  );
}
