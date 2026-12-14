/**
 * Your day's ribbon (VAN-5056 point 2): the day, midnight to midnight, as
 * one strip that scrolls sideways and opens on now, or on the working hours
 * of a past day; the hours outside them hatched, as on the Agents page.
 * Its lanes, each drawn only while a connected source fills it (the day's
 * `sees`): Talk, a bar for each meeting or call at its true length; Mail, a
 * bin a quarter hour wide for what came in above the line and what was
 * sent below it, its height its count; Work, a pill for each half hour's
 * closes; then Asks and Agents (`day-lanes.tsx`, VAN-5057). A mark says what it is on hover, and a press opens its
 * card under the strip, in the page's flow, so it pushes the asks down
 * instead of covering them. When now scrolls out of view, a button in the
 * strip's corner brings it back.
 */
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import type { Activity } from '../../../hub/src/day/activity.ts';
import type { DayModel } from '../../../hub/src/day/model.ts';
import { Icon } from '../kit/icon.tsx';
import { DAY_MIN, WORK_FROM, WORK_TO, activityOf, besideOf, hourWord, isTalk, minutesIn, ribbonOf, type Bar, type Bin } from './day-plot.ts';
import { AskMarks, RUN_ROW, RunBars, type Tipped } from './day-lanes.tsx';
import { ItemRow, KIND, People, TalkActs, TalkState, clockOf, lengthOf, plural, sayOne, spanOf, talkName } from './day-bits.tsx';

const pct = (m: number): string => `${((m / DAY_MIN) * 100).toFixed(4)}%`;
/** Half a closed chip's width with its count, in pixels, and a little air before now. */
const PILL_HALF = 26;
/** The narrowest a conversation's block is drawn, in pixels, so its title always shows in it. */
const TITLED = 120;
/** The widest a short conversation's block grows for its title, in pixels; its title takes two lines in it. */
const TITLE_MAX = 200;
/** About how wide one letter of a title is, in pixels, and the room its icon and padding take. */
const LETTER = 6.6;
const TITLE_PAD = 36;
/** How far before the working hours a past day opens, in minutes. */
const MARGIN = 45;
/** A card's widest, in pixels. */
const CARD_W = 520;
/** The now label's width and half an hour label's, in pixels: an hour label it would cover is left out. */
const NOW_W = 128;
const HOUR_HALF = 24;
/** The mail lane's height, in pixels; each half holds one direction. */
const MAIL_H = 68;
/** A conversation's row in the talk lane, in pixels, and its bar's top. */
const ROW_H = 56;
const BAR_TOP = 9;

type Picked = { readonly id: string; readonly el: HTMLElement };
/** The strip's measures, read from the page: an hour's width and the name column's. */
type Geo = { readonly hour: number; readonly name: number };

/** Where a card or a tip sits in the ribbon's box: left of the mark's middle, clamped to the box. */
function placeOf(box: HTMLElement, el: HTMLElement): { readonly x: number; readonly top: number; readonly width: number } {
  const b = box.getBoundingClientRect();
  const r = el.getBoundingClientRect();
  return { x: r.left + r.width / 2 - b.left, top: r.top - b.top, width: b.width };
}

function Tip({ box, tip }: { readonly box: HTMLElement | null; readonly tip: { readonly el: HTMLElement; readonly text: string } | null }) {
  if (!box || !tip) return null;
  const p = placeOf(box, tip.el);
  return (
    <div className="dd-tip" aria-hidden="true" style={{ left: Math.max(8, Math.min(p.width - 8, p.x)), top: p.top - 6 }}>
      {tip.text}
    </div>
  );
}

/** The card a pressed mark opens, under the strip in the page's flow, its notch at the mark. */
function Card({ box, picked, close, children, kind, label }: { readonly box: HTMLElement; readonly picked: Picked; readonly close: () => void; readonly children: ReactNode; readonly kind: string; readonly label: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const p = placeOf(box, picked.el);
  const w = Math.min(CARD_W, p.width);
  const left = Math.max(0, Math.min(p.width - w, p.x - 48));
  useEffect(() => ref.current?.scrollIntoView?.({ block: 'nearest', behavior: 'smooth' }), [picked.id]);
  return (
    <div ref={ref} className={`dd-card dk-${kind}`} role="dialog" aria-label={label} style={{ marginLeft: left, width: w, '--ax': `${Math.max(16, Math.min(w - 16, p.x - left))}px` } as CSSProperties}>
      <button type="button" className="td-x dd-cx" aria-label="Close" onClick={close}>
        <Icon name="close" size={14} />
      </button>
      {children}
    </div>
  );
}

function TalkCard({ a, m, now, read, clock }: { readonly a: Activity; readonly m: DayModel; readonly now: string | undefined; readonly read: (a: Activity) => void; readonly clock: (at: string) => string }) {
  const during = activityOf(m.fold.chapters).filter((o) => !isTalk(o) && Date.parse(o.at) >= Date.parse(a.at) && Date.parse(o.at) < Date.parse(a.end ?? a.at));
  const n = (k: Activity['kind']) => during.filter((o) => o.kind === k).length;
  const said = [n('mail-in') ? `${plural(n('mail-in'), 'mail')} came in` : '', n('mail-out') ? `you sent ${n('mail-out')}` : '', n('closed') ? `you closed ${n('closed')}` : ''].filter(Boolean).join(', ');
  return (
    <>
      <p className="dd-ck">
        <Icon name={KIND[a.kind].icon} size={14} />
        {KIND[a.kind].word}
      </p>
      <h3 className="dd-ct">{talkName(a)}</h3>
      <p className="dd-cm">
        <span>{spanOf(m.zone)(a.at, a.end ?? a.at)}</span>
        <span>{lengthOf(a.at, a.end ?? a.at)}</span>
        <TalkState a={a} just={a.id === m.fold.justEnded} now={now} />
      </p>
      <People a={a} />
      <TalkActs a={a} read={read} />
      {said ? <p className="dd-while">While it ran, {said}.</p> : null}
    </>
  );
}

function BinCard({ b, clock, zoneClock }: { readonly b: Bin; readonly clock: (at: string) => string; readonly zoneClock: (m: number) => string }) {
  return (
    <>
      <p className="dd-ck">
        <Icon name={KIND[b.kind].icon} size={14} />
        {b.items.length} {b.kind === 'mail-in' ? 'came in' : KIND[b.kind].many}, {zoneClock(b.from)} to {zoneClock(b.to)}
      </p>
      <ul className="dd-list">
        {b.items.map((a) => (
          <ItemRow key={a.id} a={a} clock={clock} />
        ))}
      </ul>
    </>
  );
}

/** A minute of the day as a clock, for a bin's edges: 9:45 AM. */
const minuteClock = (m: number): string => `${Math.floor(m / 60) % 12 || 12}:${String(m % 60).padStart(2, '0')} ${m % DAY_MIN < 720 ? 'AM' : 'PM'}`;

export function Ribbon({ m, now, read }: { readonly m: DayModel; readonly now: string | undefined; readonly read: (a: Activity) => void }) {
  const box = useRef<HTMLDivElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const [picked, setPicked] = useState<Picked | null>(null);
  const held = useRef<Picked | null>(null);
  held.current = picked;
  const [tip, setTip] = useState<{ readonly el: HTMLElement; readonly text: string } | null>(null);
  const [geo, setGeo] = useState<Geo>({ hour: 160, name: 104 });
  const [side, setSide] = useState<'before' | 'after' | undefined>();
  const [, redraw] = useState(0);
  const clock = clockOf(m.zone);
  const span = spanOf(m.zone);
  const min = minutesIn(m.day, m.zone);
  const acts = activityOf(m.fold.chapters);
  const r = ribbonOf(acts, min, (a) => (Math.min(TITLE_MAX, Math.max(TITLED, (talkName(a).length * LETTER) / 2 + TITLE_PAD)) / geo.hour) * 60);
  const beside = besideOf(m.fold.beside, min);
  const nowAt = now ? min(now) : undefined;
  const nowPx = nowAt === undefined ? undefined : (nowAt / 60) * geo.hour;
  const toNow = (s: HTMLElement, g: Geo): number => (nowPx === undefined ? ((WORK_FROM - MARGIN) / 60) * g.hour : (nowAt! / 60) * g.hour - (s.clientWidth - g.name) * 0.62);

  // The strip's measures follow the page: an hour is wider on a desk than on a phone.
  useLayoutEffect(() => {
    const s = scroller.current;
    const track = s?.querySelector<HTMLElement>('.dd-track');
    if (!s || !track) return;
    const read = () => setGeo((g) => (g.hour === track.offsetWidth / 24 && g.name === track.offsetLeft ? g : { hour: track.offsetWidth / 24, name: track.offsetLeft }));
    read();
    if (typeof ResizeObserver === 'undefined') return;
    const o = new ResizeObserver(read);
    o.observe(s);
    return () => o.disconnect();
  }, []);

  // Each day opens where it matters: today on now, a past day on its working hours.
  useLayoutEffect(() => {
    const s = scroller.current;
    const track = s?.querySelector<HTMLElement>('.dd-track');
    if (!s || !track) return;
    s.scrollLeft = toNow(s, { hour: track.offsetWidth / 24, name: track.offsetLeft });
    setPicked(null);
    // Keyed on the day alone: the read each minute must not scroll the strip back.
  }, [m.day]);

  // Scrolling moves an open card's notch, and says which side now has gone to.
  useEffect(() => {
    const s = scroller.current;
    if (!s) return;
    let frame = 0;
    const look = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const from = s.scrollLeft;
        const to = from + s.clientWidth - geo.name;
        setSide(nowPx === undefined ? undefined : nowPx < from + 8 ? 'before' : nowPx > to - 8 ? 'after' : undefined);
        if (held.current) redraw((n) => n + 1);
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
  }, [nowPx, geo.name]);

  useEffect(() => {
    if (!picked) return;
    const key = (e: KeyboardEvent) => e.key === 'Escape' && setPicked(null);
    const down = (e: PointerEvent) => {
      const t = e.target as Element;
      if (!t.closest('.dd-card') && !t.closest('[data-mark]')) setPicked(null);
    };
    document.addEventListener('keydown', key);
    document.addEventListener('pointerdown', down);
    return () => {
      document.removeEventListener('keydown', key);
      document.removeEventListener('pointerdown', down);
    };
  }, [picked]);

  const tipped: Tipped = (text) => ({
    'aria-label': text,
    onPointerEnter: (e) => setTip({ el: e.currentTarget, text }),
    onPointerLeave: () => setTip(null),
    onFocus: (e) => setTip({ el: e.currentTarget, text }),
    onBlur: () => setTip(null),
  });

  const mark = (id: string, text: string) => ({
    'data-mark': id,
    'aria-label': text,
    'aria-expanded': picked?.id === id,
    onPointerEnter: (e: { currentTarget: HTMLElement }) => setTip({ el: e.currentTarget, text }),
    onPointerLeave: () => setTip(null),
    onFocus: (e: { currentTarget: HTMLElement }) => setTip({ el: e.currentTarget, text }),
    onBlur: () => setTip(null),
    onClick: (e: { currentTarget: HTMLElement }) => {
      // The element is read now: the event lets go of it before the state's update runs.
      const el = e.currentTarget;
      setTip(null);
      setPicked((p) => (p?.id === id ? null : { id, el }));
    },
  });

  const bar = (b: Bar) => {
    const to = Math.max(b.end, b.from + 6);
    // The bar along the block's foot is the conversation's true length; the block itself is as wide as its title needs.
    const fill = Math.min(1, Math.max(b.to - b.from, 1) / (to - b.from));
    const later = nowAt !== undefined && b.from > nowAt;
    const ready = b.a.transcript === 'ready';
    const id = `t:${b.a.id}`;
    const words = `${talkName(b.a)}, ${span(b.a.at, b.a.end ?? b.a.at)}${ready ? ', transcript ready' : ''}`;
    return (
      <button key={id} type="button" className={`dd-bar dk-${b.a.kind}${later ? ' later' : ''}${b.a.id === m.fold.justEnded ? ' just' : ''}`} style={{ left: pct(b.from), width: pct(to - b.from), top: BAR_TOP + b.row * ROW_H } as CSSProperties} {...mark(id, words)}>
        <i className="dd-len" style={{ width: `calc(${(fill * 100).toFixed(2)}% - 6px)` }} />
        <span className="dd-bh">
          <Icon name={KIND[b.a.kind].icon} size={14} />
          <span className="dd-bt">{talkName(b.a)}</span>
        </span>
        {ready ? (
          <span className="dd-btx" aria-hidden="true">
            <Icon name="quote" size={11} />
          </span>
        ) : null}
      </button>
    );
  };

  const half = MAIL_H / 2 - 14;
  const bin = (b: Bin) => {
    const n = b.items.length;
    const words = n === 1 ? sayOne(b.items[0]!) : `${n} ${b.kind === 'mail-in' ? 'came in' : KIND[b.kind].many}, ${minuteClock(b.from)} to ${minuteClock(b.to)}`;
    const id = `b:${b.id}`;
    if (b.kind === 'closed') {
      // A bin's chip sits at the mean of its closes, and wholly before now, so closed work never reads as ahead of it.
      const at = b.items.reduce((sum, a) => sum + min(a.at), 0) / n;
      const left = nowAt !== undefined ? Math.min(at, nowAt - (PILL_HALF / geo.hour) * 60) : at;
      return (
        <button key={id} type="button" className="dd-pill dk-closed" style={{ left: pct(left) }} {...mark(id, words)}>
          <Icon name="check" size={12} />
          {n > 1 ? n : null}
        </button>
      );
    }
    const up = b.kind === 'mail-in';
    const h = Math.max(4, (n / r.busiest) * half);
    return (
      <button key={id} type="button" className={`dd-bin dk-${b.kind}${up ? ' up' : ''}`} style={{ left: pct(b.from), width: pct(b.to - b.from), height: Math.max(24, h + 16) }} {...mark(id, words)}>
        <i style={{ height: h }} />
        {n >= Math.max(3, r.busiest / 2) ? <em>{n}</em> : null}
      </button>
    );
  };

  // The now label sits right of now: an hour label under it is left out, and only that one.
  const covered = (h: number): boolean => nowPx !== undefined && h * geo.hour + HOUR_HALF > nowPx - 6 && h * geo.hour - HOUR_HALF < nowPx + NOW_W;
  const shown = picked ? (picked.id.startsWith('t:') ? r.bars.find((b) => `t:${b.a.id}` === picked.id) : r.bins.find((b) => `b:${b.id}` === picked.id)) : undefined;
  const count = (k: Activity['kind']) => acts.filter((a) => a.kind === k).length;
  const talks = count('meeting') + count('call');
  // A lane draws only while a connected source fills it.
  const sees = (...kinds: readonly Activity['kind'][]) => kinds.some((k) => m.sees.includes(k));
  const ready = acts.filter((a) => isTalk(a) && a.transcript === 'ready').length;
  const back = () => {
    const s = scroller.current;
    if (s) s.scrollTo({ left: toNow(s, geo), behavior: 'smooth' });
  };
  return (
    <div className="dd-box" ref={box}>
      <div className="dd-strip">
        <div className="dd-scroll" ref={scroller}>
          <div className="dd-grid">
            <div className="dd-bg" aria-hidden="true">
              <i className="dd-off" style={{ left: 0, width: pct(WORK_FROM) }} />
              <i className="dd-off" style={{ left: pct(WORK_TO), right: 0 }} />
              {Array.from({ length: 24 }, (_, h) => (
                <i key={h} className={`dd-hr${h * 60 >= WORK_FROM && h * 60 <= WORK_TO ? ' work' : ''}`} style={{ left: pct(h * 60) }} />
              ))}
              {nowAt !== undefined ? <i className="dd-now" style={{ left: pct(nowAt) }} /> : null}
            </div>
            <div className="dd-name dd-corner">
              {side ? (
                <button type="button" className="dd-back" aria-label="Back to now" onClick={back}>
                  {side === 'before' ? <Icon name="left" size={12} /> : null}
                  Now
                  {side === 'after' ? <Icon name="right" size={12} /> : null}
                </button>
              ) : null}
            </div>
            <div className="dd-track dd-axis">
              {Array.from({ length: 24 }, (_, h) => h)
                .filter((h) => !covered(h))
                .map((h) => (
                  <span key={h} className={`dd-hl${h * 60 >= WORK_FROM && h * 60 < WORK_TO ? ' work' : ''}${h ? '' : ' dd-h0'}`} style={{ left: pct(h * 60) }}>
                    {hourWord(h)}
                  </span>
                ))}
              {nowAt !== undefined && now ? (
                <span className="dd-nowl" style={{ left: pct(nowAt) }}>
                  Now {clock(now)}
                </span>
              ) : null}
            </div>
            {sees('meeting', 'call') ? (
              <>
                <div className="dd-name">
                  <b>Talk</b>
                  <span>{plural(talks, 'talk')}</span>
                  {ready ? (
                    <span className="dd-rk" title="Transcripts ready to read">
                      <i>
                        <Icon name="quote" size={9} />
                      </i>
                      {ready} ready
                    </span>
                  ) : null}
                </div>
                <div className="dd-track dd-talk" style={{ height: r.rows * ROW_H + BAR_TOP + 2 }}>
                  {r.bars.map(bar)}
                </div>
              </>
            ) : null}
            {sees('mail-in', 'mail-out') ? (
              <>
                <div className="dd-name">
                  <b>Mail</b>
                  <span className="dk-mail-in">{count('mail-in')} in</span>
                  <span className="dk-mail-out">{count('mail-out')} sent</span>
                </div>
                <div className="dd-track dd-mail" style={{ height: MAIL_H }}>
                  <i className="dd-mid" />
                  {r.bins.filter((b) => b.kind !== 'closed').map(bin)}
                </div>
              </>
            ) : null}
            <div className="dd-name">
              <b>Work</b>
              <span>{count('closed')} closed</span>
              {sees('asked') && beside.asks.length ? <span className="dd-askn">{plural(beside.asks.length, 'ask', 'asks')}</span> : null}
            </div>
            <div className="dd-track dd-work">
              {r.bins.filter((b) => b.kind === 'closed').map(bin)}
              {sees('asked') ? <AskMarks b={beside} tip={tipped} clock={clock} /> : null}
            </div>
            {sees('run') ? (
              <>
                <div className="dd-name">
                  <b>Agents</b>
                  <span>{beside.working} working</span>
                  {beside.more ? (
                    <a className="dd-more" href="/floor" title={`${beside.more} not drawn here`}>
                      {beside.total} today
                    </a>
                  ) : null}
                </div>
                <div className="dd-track dd-runs" style={{ height: beside.rows * RUN_ROW + 8 }}>
                  <RunBars b={beside} tip={tipped} span={span} />
                </div>
              </>
            ) : null}
          </div>
        </div>
      </div>
      <Tip box={box.current} tip={tip} />
      {picked && shown && box.current ? (
        <Card box={box.current} picked={picked} close={() => setPicked(null)} kind={'a' in shown ? shown.a.kind : shown.kind} label={'a' in shown ? talkName(shown.a) : `${shown.items.length} ${KIND[shown.kind].many}`}>
          {'a' in shown ? <TalkCard a={shown.a} m={m} now={now} read={read} clock={clock} /> : <BinCard b={shown} clock={clock} zoneClock={minuteClock} />}
        </Card>
      ) : null}
    </div>
  );
}
