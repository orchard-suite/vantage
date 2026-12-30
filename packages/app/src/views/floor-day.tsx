/**
 * The day on the Agents page (VANW-1357, VANW-1365): one day, midnight to
 * midnight, as one scrolling line, each run's lane on one line. It opens on the working hours with a little of each
 * side showing; the hours outside them are dimmed. Each run is a lane: a
 * thin line while its session was open, a bar for each item it held, in
 * its state's color, a mark for each other act it made on an item, and the
 * acts at the end of its bar: Steer, Stop, and Open while it holds an item,
 * Answer or Reply at now while it waits on the reader,
 * Resume once a person stopped it, Restart and its notes once it stopped
 * before it finished. The lanes are one list, or grouped under their
 * programs. The runs no person started, the jobs, are a group of their own
 * under the sessions (VAN-3167): one line of when each ran, which opens to
 * a lane each. When work comes next (floor-next.tsx), the lanes at work
 * stand first, then what comes next, then the lanes not at work.
 */
import { Fragment, useLayoutEffect, useRef, useState, type CSSProperties, type FormEvent, type ReactNode } from 'react';
import type { DayLine, DayRow, LaneState, Restart } from '../../../hub/src/web/floor-day.ts';
import type { FloorGroup } from '../../../hub/src/web/floor-page.ts';
import { Icon } from '../kit/icon.tsx';
import { PersonFace } from '../kit/marks.tsx';
import { send } from '../lib/api.ts';
import { useActs } from '../lib/acts.tsx';
import { LATE, UpNext } from './floor-next.tsx';
import { useWires, Wires } from './floor-wires.tsx';

const pct = (n: number): string => `${(n * 100).toFixed(3)}%`;
const HOUR = 1 / 24;
/** How much of each side of the working hours shows when the day opens, in hours. */
const MARGIN = 0.75;
/** How much of what comes next stays in view as the day opens, and how much shows left of now on a phone, in hours. */
const AHEAD = 3;
const NOW_LEFT = 0.25;
/** Below this width the day opens on the last few hours instead, so now shows. */
const NARROW = 700;
/** The room the acts after a bar at work take, in pixels: with their words, and as icons on a phone. */
const ROOM = 220;
const ROOM_NARROW = 160;

const STATE_WORDS: Record<LaneState | 'next', string> = { working: 'working', next: 'next', waits: 'waits', idle: 'idle', stopped: 'stopped', finished: 'done' };

/** Starts a stopped run's work again, then the page reads again. */
export function RestartButton({ r, small = true }: { readonly r: Restart; readonly small?: boolean }) {
  const { refresh } = useActs();
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState('');
  const go = (): void => {
    setBusy(true);
    send(r.method, r.url, r.body)
      .then(() => refresh())
      .catch((e: unknown) => setSaid(e instanceof Error ? e.message : 'It did not restart.'))
      .finally(() => setBusy(false));
  };
  return (
    <>
      <button type="button" className={`btn go${small ? ' sm' : ''}`} disabled={busy} title={r.title} onClick={go}>
        <Icon name="play" size={12} />
        <span className="dy-al">Restart</span>
      </button>
      {said ? (
        <span className="fl-say" role="status">
          {said}
        </span>
      ) : null}
    </>
  );
}

/** The acts at the end of a lane's bar. */
function LaneActs({ r, steering, onSteer }: { readonly r: DayRow; readonly steering: boolean; readonly onSteer: () => void }) {
  const { refresh } = useActs();
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<{ readonly text: string; readonly bad: boolean } | null>(null);
  const run = (act: 'stop' | 'resume'): void => {
    setBusy(true);
    send('POST', `/api/v1/runs/${encodeURIComponent(r.id)}/${act}`)
      .then(() => {
        setSaid({ text: act === 'stop' ? 'Stopped.' : 'Resumed.', bad: false });
        return refresh();
      })
      .catch((e: Error) => setSaid({ text: e.message, bad: true }))
      .finally(() => setBusy(false));
  };
  const open = (
    <a className="btn sm ghost" href={r.href} title="See the agent's work">
      <Icon name="open" size={12} />
      <span className="dy-al">{r.state === 'stopped' ? 'Notes' : 'Open'}</span>
    </a>
  );
  // It waits on the reader: its panel opens with the question, or with a box for what it does next.
  const act = r.act ? (
    <a className="btn sm primary" href={r.href} title={r.act === 'answer' ? `Answer ${r.key ?? r.title}` : `Write to the agent on ${r.key ?? r.title}`}>
      {r.act === 'answer' ? 'Answer' : 'Reply'}
    </a>
  ) : null;
  // A steer is heard on an item the run claims, so it is offered while the run holds one.
  const acts = r.claimed ? (
    <>
      {act}
      {r.act === 'reply' ? null : (
        <button type="button" className="btn sm" aria-expanded={steering} title={`Steer ${r.key ?? r.title}`} onClick={onSteer}>
          <Icon name="steer" size={12} />
          <span className="dy-al">Steer</span>
        </button>
      )}
      <button type="button" className="btn sm stop" disabled={busy} title={`Stop ${r.key ?? r.title}`} onClick={() => run('stop')}>
        <Icon name="stop" size={12} />
        <span className="dy-al">Stop</span>
      </button>
      {open}
    </>
  ) : r.resume ? (
    <>
      <button type="button" className="btn sm go" disabled={busy} title="It picks the item up again" onClick={() => run('resume')}>
        <Icon name="play" size={12} />
        <span className="dy-al">Resume</span>
      </button>
      {open}
    </>
  ) : r.restart ? (
    <>
      <RestartButton r={r.restart} />
      {open}
    </>
  ) : r.state === 'finished' ? null : (
    <>
      {act}
      {open}
    </>
  );
  if (!acts && !said) return null;
  return (
    <>
      {acts}
      {said ? (
        <span className={`dy-said${said.bad ? ' bad' : ''}`} role="status">
          {said.text}
        </span>
      ) : null}
    </>
  );
}

/** A message to a run at work, in a row of its own under its lane. */
function SteerRow({ r, onDone }: { readonly r: DayRow; readonly onDone: () => void }) {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<string | null>(null);
  const steer = (e: FormEvent): void => {
    e.preventDefault();
    setBusy(true);
    send('POST', `/api/v1/runs/${encodeURIComponent(r.id)}/steer`, { text })
      .then(() => {
        setText('');
        onDone();
      })
      .catch((x: Error) => setSaid(x.message))
      .finally(() => setBusy(false));
  };
  return (
    <form className="dy-steer" onSubmit={steer}>
      <label htmlFor={`steer-${r.id}`}>{`Steer ${r.key ?? r.title}`}</label>
      <input className="field" id={`steer-${r.id}`} name="text" maxLength={1000} autoComplete="off" placeholder="Message to the agent" required value={text} onChange={(e) => setText(e.target.value)} autoFocus />
      <button className="btn primary sm" disabled={busy}>
        Send
      </button>
      <button type="button" className="btn ghost sm" onClick={onDone}>
        Cancel
      </button>
      {said ? (
        <span className="dy-said bad" role="status">
          {said}
        </span>
      ) : null}
    </form>
  );
}

/** A bar's color: an item it holds now is in the lane's state; one it let go of is done, save the last of a run that stopped. */
const spanTone = (r: DayRow, open: boolean, last: boolean): LaneState => (open ? r.state : r.state === 'stopped' && last ? 'stopped' : 'finished');

function Lane({ r, now, lit, steering, onSteer }: { readonly r: DayRow; /** Now, as a share of the day; none on a day that is over. */ readonly now: number | null; readonly lit: ReadonlySet<string> | undefined; readonly steering: boolean; readonly onSteer: () => void }) {
  const end = Math.max(r.life.to, ...r.spans.map((s) => s.to));
  const holds = r.spans.flatMap((s) => (s.open ? [s.key] : []));
  // Acts sit after the bar, and at now on a lane that waits on the reader, so they show however long ago its bar ended; near the end of the day they sit before it.
  const from = r.act && now !== null ? now : end;
  const late = from > LATE;
  const at: CSSProperties = late ? { right: `calc(${pct(1 - from)} + ${r.state === 'stopped' ? 30 : 8}px)` } : { left: `calc(${pct(from)} + ${r.state === 'stopped' ? 30 : 8}px)` };
  return (
    <div className={`dy-row ${r.state}${holds.some((k) => lit?.has(k)) ? ' on' : ''}`} data-run={r.id} data-items={holds.join(' ') || undefined} title={r.words}>
      <a className="dy-name" href={r.href}>
        <span className={`dy-dot ${r.state}`} aria-hidden="true" />
        <PersonFace who={r.person} size="sm" />
        {r.key ? <span className="key">{r.key}</span> : null}
        <span className="dy-t" title={`${r.title}\n${r.before ? `${r.status}, open since ${r.before}` : r.status}`}>
          {r.title}
        </span>
        <span className={`dy-st ${r.state}`}>{r.tag}</span>
      </a>
      <div className="dy-tr">
        <i className={`dy-life ${r.state}`} style={{ left: pct(r.life.from), width: pct(Math.max(0, r.life.to - r.life.from)) }} />
        {r.spans.map((s, i) => (
          <i key={i} data-bar={s.open ? s.key : undefined} className={`dy-bar ${spanTone(r, s.open, s.to >= end)}`} title={`${s.key}, ${r.status}`} style={{ left: pct(s.from), width: pct(Math.max(0, s.to - s.from)) }} />
        ))}
        {r.marks.map((m, i) => (
          <i key={`m${i}`} className="dy-mark" title={m.words} style={{ left: pct(m.at) }} />
        ))}
        {r.state === 'stopped' ? (
          <span className="dy-flag" style={{ left: `calc(${pct(end)} + 4px)` }} aria-label="Stopped before it finished">
            !
          </span>
        ) : null}
        <span className="dy-acts" style={at}>
          <LaneActs r={r} steering={steering} onSteer={onSteer} />
        </span>
      </div>
    </div>
  );
}

/** Lanes under their program, programs by name and the lanes under none last. */
function groups(rows: readonly DayRow[]): { readonly name: string; readonly rows: readonly DayRow[] }[] {
  const by = new Map<string, DayRow[]>();
  for (const r of rows) by.set(r.program ?? '', [...(by.get(r.program ?? '') ?? []), r]);
  return [...by]
    .sort((a, b) => (a[0] ? (b[0] ? a[0].localeCompare(b[0]) : -1) : 1))
    .map(([name, rows]) => ({ name: name || 'No program', rows }));
}

/** Someone is at it: it works, or waits on its person. */
const atWork = (r: DayRow): boolean => r.state === 'working' || r.state === 'waits';

/** The lanes nobody is at, under what comes next: idle, stopped, and done. */
function NotAtWork({ rows, lane }: { readonly rows: readonly DayRow[]; readonly lane: (r: DayRow) => ReactNode }) {
  if (!rows.length) return null;
  return (
    <section className="dy-grp" aria-label="Not at work">
      <h2>
        <span>Not at work</span>
        <span className="dy-gn">{rows.length}</span>
      </h2>
      {rows.map(lane)}
    </section>
  );
}

/** The jobs of the day: one line of when each ran, in its state's color; the line opens to a lane each, and a lane leads to its run. */
function Jobs({ jobs, lane }: { readonly jobs: readonly DayRow[]; readonly lane: (r: DayRow) => ReactNode }) {
  const [open, setOpen] = useState(false);
  const stopped = jobs.filter((j) => j.state === 'stopped').length;
  const live = jobs.filter((j) => j.state === 'working' || j.state === 'waits' || j.state === 'idle').length;
  const said = [live ? `${live} at work` : '', stopped ? `${stopped} stopped` : ''].filter(Boolean).join(', ');
  return (
    <section className="dy-grp dy-jobs" aria-label="Jobs">
      <h2>
        <button type="button" className="dy-fold" aria-expanded={open} onClick={() => setOpen(!open)}>
          <Icon name="chevron" size={12} />
          <span>Jobs</span>
          <span className="dy-gn">{jobs.length}</span>
        </button>
      </h2>
      {open ? (
        jobs.map(lane)
      ) : (
        <div className={`dy-row ${stopped ? 'stopped' : 'finished'}`} data-jobs={jobs.length} onClick={() => setOpen(true)}>
          <button type="button" className="dy-name" onClick={() => setOpen(true)} title="Show a lane for each job">
            <span className={`dy-dot ${stopped ? 'stopped' : live ? 'working' : 'finished'}`} aria-hidden="true" />
            <span className="dy-t">{`${jobs.length} ${jobs.length === 1 ? 'job' : 'jobs'} no person started`}</span>
            {said ? <span className={`dy-st ${stopped ? 'stopped' : 'working'}`}>{said}</span> : null}
          </button>
          <div className="dy-tr">
            {jobs.map((j) => {
              const to = Math.max(j.life.to, ...j.spans.map((s) => s.to));
              return <i key={j.id} className={`dy-bar ${j.state}`} title={j.words} style={{ left: pct(j.life.from), width: pct(Math.max(0, to - j.life.from)) }} />;
            })}
          </div>
        </div>
      )}
    </section>
  );
}

/**
 * Where a day opens, as a share of the day at the left edge. Today keeps
 * the now line in view with room after it for the acts at the end of a bar;
 * on a wide screen it shows the working hours when now is among them. A day
 * that is over opens on its working hours, or an hour before its first run
 * when none ran in them.
 */
export function opening(d: Pick<DayLine, 'work' | 'now' | 'next'> & { readonly rows: readonly Pick<DayRow, 'life' | 'spans'>[]; readonly jobs?: readonly Pick<DayRow, 'life' | 'spans'>[] }, w: number, shown: number, narrow: boolean): number {
  const room = (narrow ? ROOM_NARROW : ROOM) / w;
  const width = shown / w;
  const from = narrow ? d.work.from : d.work.from - MARGIN * HOUR;
  if (d.now !== null) {
    // What comes next is read right of now: up to a few hours of it stay in view, and on a phone now opens at the left.
    const bars = (d.next?.rows ?? []).flatMap((r) => (r.bar ? [r.bar.to] : []));
    const ahead = bars.length ? Math.min(AHEAD * HOUR, Math.max(...bars) - d.now) : 0;
    if (narrow && bars.length) return Math.max(0, Math.min(1 - width, d.now - NOW_LEFT * HOUR));
    const end = Math.min(1, d.now + ahead + room) - width;
    if (narrow) return Math.max(d.now - 2.5 * HOUR, end);
    // What is at work now shows a little of its bar, early in the working hours too.
    return Math.max(0, Math.min(from, d.now - MARGIN * HOUR), d.now < from ? 0 : end);
  }
  const marks = [...d.rows, ...(d.jobs ?? [])].flatMap((r) => [r.life, ...r.spans]).filter((m) => m.to > m.from || m.from > 0);
  if (!marks.length || marks.some((m) => m.to >= d.work.from && m.from <= d.work.to)) return from;
  return Math.max(0, Math.min(...marks.map((m) => m.from)) - HOUR);
}

/**
 * One day's lanes. `home` counts the reader's asks to go back to now: each
 * new count scrolls the day to where it opened.
 */
export function Day({ d, group, empty, home = 0 }: { readonly d: DayLine; readonly group: FloorGroup; readonly empty: string; readonly home?: number }) {
  const scroller = useRef<HTMLDivElement>(null);
  const track = useRef<HTMLDivElement>(null);
  const goHome = useRef<(follow?: boolean) => void>(() => undefined);
  const dayRef = useRef(d);
  const [steer, setSteer] = useState<string | null>(null);
  const grid = useRef<HTMLDivElement>(null);
  const { lit, wires, on } = useWires(grid, d);
  const vis = (d.work.to - d.work.from) / HOUR + 2 * MARGIN;
  useLayoutEffect(() => {
    const el = scroller.current;
    const bar = track.current;
    if (!el || !bar) return;
    // The day opens on now: today with the now line in view, a day that is over on its working hours, or on its first run when none ran in them.
    // It follows now as the page reads again until the reader scrolls it; after that it keeps their place, even through a change of width.
    const narrow = el.clientWidth < NARROW;
    let at: number | null = null;
    let set = -1;
    let moved = false;
    const place = (): void => {
      const w = bar.offsetWidth;
      if (!w) return;
      if (at === null) at = opening(dayRef.current, w, el.clientWidth - (el.querySelector<HTMLElement>('.dy-corner')?.offsetWidth ?? 0), narrow);
      el.scrollLeft = w * at;
      set = el.scrollLeft;
    };
    const keep = (): void => {
      if (!bar.offsetWidth || Math.abs(el.scrollLeft - set) < 2) return;
      at = el.scrollLeft / bar.offsetWidth;
      moved = true;
    };
    goHome.current = (follow = false) => {
      if (follow && moved) return;
      moved = false;
      at = null;
      place();
    };
    // Back on the page with now out of view, the day goes back to now.
    const back = (): void => {
      const now = dayRef.current.now;
      if (document.visibilityState !== 'visible' || now === null || !bar.offsetWidth) return;
      const x = now * bar.offsetWidth;
      if (x < el.scrollLeft || x > el.scrollLeft + el.clientWidth) goHome.current();
    };
    place();
    const seen = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(place);
    seen?.observe(bar);
    el.addEventListener('scroll', keep, { passive: true });
    document.addEventListener('visibilitychange', back);
    return () => {
      seen?.disconnect();
      el.removeEventListener('scroll', keep);
      document.removeEventListener('visibilitychange', back);
    };
    // Only where the day opens; a read again is followed below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useLayoutEffect(() => {
    dayRef.current = d;
    goHome.current(true);
  }, [d]);
  useLayoutEffect(() => {
    if (home) goHome.current();
  }, [home]);
  const lane = (r: DayRow) => (
    <Fragment key={r.id}>
      <Lane r={r} now={d.now} lit={lit} steering={steer === r.id} onSteer={() => setSteer(steer === r.id ? null : r.id)} />
      {steer === r.id && r.claimed ? <SteerRow r={r} onDone={() => setSteer(null)} /> : null}
    </Fragment>
  );
  return (
    <div className="dy-box">
      <div className={`dy${d.next ? ' ahead' : ''}${lit ? ' lit' : ''}`} id="day" ref={scroller} style={{ '--vis': vis } as CSSProperties}>
        <div className="dy-grid" ref={grid} {...on}>
          <div className="dy-head">
            <div className="dy-corner" aria-hidden="true">
              {(['working', ...(d.next ? (['next'] as const) : []), 'waits', 'stopped', 'finished'] as const).map((s) => (
                <span key={s}>
                  <i className={`dy-bar ${s}`} />
                  {STATE_WORDS[s]}
                </span>
              ))}
              <span>
                <i className="dy-mark" />
                update
              </span>
            </div>
            <div className="dy-tr" ref={track}>
              {d.hours.slice(0, -1).map((h) => (
                <span key={h.at} className={`dy-tick${h.work ? ' work' : ''}`} style={{ left: pct(h.at) }}>
                  {h.label}
                </span>
              ))}
            </div>
          </div>
          <div className="dy-bg" aria-hidden="true">
            <i className="dy-off" style={{ left: 0, width: pct(d.work.from) }} />
            <i className="dy-off" style={{ left: pct(d.work.to), right: 0 }} />
            {d.hours.map((h) => (
              <i key={h.at} className={`dy-hr${h.work ? ' work' : ''}`} style={{ left: pct(h.at) }} />
            ))}
            {d.now === null ? null : <i className="dy-now" style={{ left: pct(d.now) }} />}
          </div>
          {d.rows.length || d.jobs.length || d.next ? null : <p className="dy-empty">{empty}</p>}
          {d.next && group !== 'program' ? d.rows.filter(atWork).map(lane) : null}
          {d.next ? <UpNext n={d.next} lit={lit} /> : null}
          {d.next && group !== 'program' ? (
            <NotAtWork rows={d.rows.filter((r) => !atWork(r))} lane={lane} />
          ) : group === 'program'
            ? groups(d.rows).map((g) => (
                <section key={g.name} className="dy-grp" aria-label={g.name}>
                  <h2>
                    <span>{g.name}</span>
                    <span className="dy-gn">{g.rows.length}</span>
                  </h2>
                  {g.rows.map(lane)}
                </section>
              ))
            : d.rows.map(lane)}
          {d.jobs.length ? <Jobs jobs={d.jobs} lane={lane} /> : null}
          <Wires wires={wires} />
        </div>
      </div>
    </div>
  );
}
