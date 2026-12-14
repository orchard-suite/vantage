/**
 * The full day (VAN-5056 point 3): a view that fills the window, opened
 * from Your day. On top, the day as one line: each conversation a node on
 * the line at its true time with its length drawn along it and its name in
 * a label below; mail and closes raised on pins above, folded when they
 * crowd. Below it, the day's chapters as cards in a row: each conversation
 * or run of them with its transcripts, and the mail and work between,
 * whose counts open their rows in place. Pressing a node brings its
 * chapter's card; the cards in view are marked on the line.
 */
import { useCallback, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import type { Activity } from '../../../hub/src/day/activity.ts';
import type { Chapter, Group } from '../../../hub/src/day/fold.ts';
import type { DayModel } from '../../../hub/src/day/model.ts';
import { Icon } from '../kit/icon.tsx';
import { DAY_MIN, WORK_FROM, WORK_TO, activityOf, hourWord, lineOf, minutesIn, overlaps, type Node } from './day-plot.ts';
import { ItemRow, KIND, TalkActs, calWord, TalkState, clockOf, lengthOf, minutesWord, peopleOf, plural, sayOne, spanOf, talkName, whenOf } from './day-bits.tsx';

const NUM = ['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve'];
const num = (n: number, first: boolean): string => {
  const w = NUM[n] ?? String(n);
  return first ? w : w.toLowerCase();
};
/** The line's geometry, in pixels: a tier of points above it, a row of labels below it. */
const TIER = 42;
const ROW = 92;
/** How far each overlapping conversation's span and node rise above the line, in pixels, and the most lanes that rise. */
const LANE = 16;
const LANES = 2;
const TOP = 82;

/** Names, the most frequent first: Fay; Fay and Gus; Fay, Gus and Hal; Fay, Gus and 4 others. */
function namesOf(names: readonly string[]): string {
  const counts = new Map<string, number>();
  for (const n of names) counts.set(n, (counts.get(n) ?? 0) + 1);
  const all = [...counts.entries()].sort((p, q) => q[1] - p[1]).map(([n]) => n);
  if (all.length > 3) return `${all.slice(0, 2).join(', ')} and ${plural(all.length - 2, 'other')}`;
  return all.length > 1 ? `${all.slice(0, -1).join(', ')} and ${all.at(-1)}` : (all[0] ?? 'someone');
}

/** What a folded row holds, by who and what, since the card's title already counts it. */
function rowWords(kind: Activity['kind'], items: readonly Activity[]): { readonly said: string; readonly meta: string } {
  const n = items.length;
  if (kind === 'mail-in') return { said: `From ${namesOf(items.map((a) => a.who[0] ?? 'someone'))}`, meta: `${n} came in` };
  if (kind === 'mail-out') return { said: `To ${namesOf(items.flatMap((a) => a.who))}`, meta: `You sent ${n}` };
  const keys = items.map((a) => a.key ?? a.title);
  return { said: keys.length > 3 ? `${keys.slice(0, 3).join(', ')} and ${keys.length - 3} more` : keys.join(', '), meta: `You closed ${n}` };
}

/** The counts of a stretch in words, the biggest first: Ten closed and four came in. */
function saidOf(ins: number, outs: number, closed: number): string {
  const parts = [
    { n: closed, w: 'closed' },
    { n: ins, w: 'came in' },
    { n: outs, w: 'sent' },
  ]
    .filter((p) => p.n)
    .sort((p, q) => q.n - p.n)
    .map((p, i) => `${num(p.n, i === 0)} ${p.w}`);
  return parts.length > 1 ? `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}` : (parts[0] ?? 'Nothing');
}

function Fold({ id, kind, items, counted, open, toggle, clock }: { readonly id: string; readonly kind: Activity['kind']; readonly items: readonly Activity[]; readonly counted: boolean; readonly open: boolean; readonly toggle: (id: string) => void; readonly clock: (at: string) => string }) {
  if (!items.length) return null;
  const { said, meta } = rowWords(kind, items);
  const rows = [...items].sort((p, q) => Date.parse(p.at) - Date.parse(q.at));
  if (items.length === 1)
    return (
      <ul className="dd-list flat">
        <ItemRow a={items[0]!} clock={clock} />
      </ul>
    );
  return (
    <div className={`dd-fr dk-${kind}`}>
      <Icon name={KIND[kind].icon} size={14} />
      <div>
        <button type="button" className="dd-op" aria-expanded={open} aria-controls={id} onClick={() => toggle(id)}>
          {said}
        </button>
        {counted ? null : <span className="dd-fm">{meta}</span>}
        <div className={open ? 'dd-fold open' : 'dd-fold'} id={id}>
          <div>
            <ul className="dd-list" aria-hidden={!open}>
              {rows.map((a) => (
                <ItemRow key={a.id} a={a} clock={clock} />
              ))}
            </ul>
          </div>
        </div>
      </div>
    </div>
  );
}

const flat = (gs: readonly Group[]): Activity[] => gs.flatMap((g) => g.items);

function ChapterCard({ c, i, m, now, on, read, folds, clock }: { readonly c: Chapter; readonly i: number; readonly m: DayModel; readonly now: string | undefined; readonly on: boolean; readonly read: (a: Activity) => void; readonly folds: { readonly open: ReadonlySet<string>; readonly toggle: (id: string) => void }; readonly clock: (at: string) => string }) {
  const later = !!now && Date.parse(c.at) > Date.parse(now);
  const span = spanOf(m.zone)(c.at, c.end);
  // A gap card's title already counts each kind, so its rows say only who and what; a talk card's rows carry their counts.
  const fold = (key: string, kind: Activity['kind'], items: readonly Activity[]) => <Fold id={`dd-f-${i}-${key}`} kind={kind} items={items} counted={c.kind === 'gap'} open={folds.open.has(`dd-f-${i}-${key}`)} toggle={folds.toggle} clock={clock} />;
  if (c.kind === 'talk') {
    const n = c.talks.length;
    const of = (k: Activity['kind']) => c.during.filter((a) => a.kind === k);
    return (
      <section className={`dd-chap talk${later ? ' later' : ''}${on ? ' on' : ''}`} data-at={c.at} data-end={c.end} aria-label={span}>
        <p className="dd-cw">{span}</p>
        <h3 className="dd-ct">{n > 1 ? `${num(n, true)} ${overlaps(c.talks) ? 'conversations' : 'back to back'}, ${lengthOf(c.at, c.end)}` : talkName(c.talks[0]!)}</h3>
        <ul className="dd-talks">
          {c.talks.map((a) => (
            <li key={a.id} className={`dk-${a.kind}`}>
              <Icon name={KIND[a.kind].icon} size={14} />
              <div>
                {n > 1 ? <span className="dd-tn">{talkName(a)}</span> : null}
                <span className="dd-cm">
                  <span>{calWord(a)}</span>
                  <span>{clock(a.at)}</span>
                  <span>{lengthOf(a.at, a.end ?? a.at)}</span>
                  {peopleOf(a) ? <span>{peopleOf(a)}</span> : null}
                  <TalkState a={a} just={a.id === m.fold.justEnded} now={now} />
                </span>
                <TalkActs a={a} read={read} now={now} small />
              </div>
            </li>
          ))}
        </ul>
        {c.during.length ? (
          <div className="dd-during">
            <p>While you talked</p>
            {fold('in', 'mail-in', of('mail-in'))}
            {fold('out', 'mail-out', of('mail-out'))}
            {fold('done', 'closed', of('closed'))}
          </div>
        ) : null}
      </section>
    );
  }
  const ins = flat(c.in);
  const outs = flat(c.out);
  const done = flat(c.closed);
  return (
    <section className={`dd-chap${later ? ' later' : ''}${on ? ' on' : ''}`} data-at={c.at} data-end={c.end} aria-label={span}>
      <p className="dd-cw">{span}</p>
      <h3 className="dd-ct">{saidOf(ins.length, outs.length, done.length)}</h3>
      {fold('in', 'mail-in', ins)}
      {fold('out', 'mail-out', outs)}
      {fold('done', 'closed', done)}
    </section>
  );
}

function NowCard({ m, now, clock }: { readonly m: DayModel; readonly now: string; readonly clock: (at: string) => string }) {
  const acts = activityOf(m.fold.chapters);
  const t = Date.parse(now);
  const on = acts.find((a) => (a.kind === 'meeting' || a.kind === 'call') && whenOf(a, now) === 'on');
  const next = acts.filter((a) => (a.kind === 'meeting' || a.kind === 'call') && Date.parse(a.at) > t)[0];
  const last = Math.max(0, ...acts.filter((a) => Date.parse(a.at) <= t).map((a) => Math.min(t, Date.parse(a.end ?? a.at))));
  const quiet = last ? lengthOf(new Date(last).toISOString(), now) : '';
  return (
    <section className="dd-chap nowc" data-at={now} data-end={now} aria-label={`Now, ${clock(now)}`}>
      <p className="dd-cw">Now, {clock(now)}</p>
      <h3 className="dd-ct">{on ? `In ${talkName(on)} until ${clock(on.end ?? on.at)}` : last && t - last >= 30 * 60_000 ? `${quiet} quiet` : 'Between things'}</h3>
      {next ? <p className="dd-next">The next one starts in {lengthOf(now, next.at)}.</p> : null}
    </section>
  );
}

function LineNode({ n, x, y, line, selected, later, just, pick, clock }: { readonly n: Node; readonly x: number; readonly y: number; readonly line: number; readonly selected: boolean; readonly later: boolean; readonly just: boolean; readonly pick: () => void; readonly clock: (at: string) => string }) {
  const a = n.items[0]!;
  const words = n.items.length > 1 ? `${n.items.length} ${n.kind === 'mail-in' ? 'came in' : KIND[n.kind].many}, from ${clock(a.at)}` : `${sayOne(a)}, ${clock(a.at)}`;
  return (
    <>
      {n.talk ? null : <i className="dd-pin" style={{ left: x, top: y + 15, height: line - y - 15 }} />}
      <button type="button" className={`dd-node dk-${n.kind}${n.talk ? ' talk' : ''}${later ? ' later' : ''}`} style={{ left: x, top: y }} aria-pressed={selected} aria-label={words} title={words} onClick={pick}>
        <Icon name={KIND[n.kind].icon} size={n.talk ? 16 : 14} />
        {n.items.length > 1 ? <span className="dd-badge">{n.items.length}</span> : null}
      </button>
      {n.talk && n.tier >= 0 ? (
        <>
          <i className="dd-stem" style={{ left: x, top: y + 18, height: line - y + 16 + n.tier * ROW }} />
          <button type="button" className="dd-lab" style={{ left: x - 1, top: line + 34 + n.tier * ROW }} onClick={pick} tabIndex={-1} aria-hidden="true">
            <span className="dd-lw">{clock(a.at)}</span>
            <span className="dd-lt">{talkName(a)}</span>
            <span className="dd-lm">
              {lengthOf(a.at, a.end ?? a.at)}
              {peopleOf(a) ? `, ${peopleOf(a)}` : ''}
              {just ? <span className="dd-chip just">Just ended</span> : null}
              {a.transcript === 'ready' ? (
                <span className="dd-chip ready">
                  <Icon name="quote" size={11} />
                  Transcript
                </span>
              ) : null}
            </span>
          </button>
        </>
      ) : null}
    </>
  );
}

export function FullDay({ m, now, open, close, read, step }: { readonly m: DayModel; readonly now: string | undefined; readonly open: boolean; readonly close: () => void; readonly read: (a: Activity) => void; readonly step: (day: string) => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const lineBox = useRef<HTMLDivElement>(null);
  const reel = useRef<HTMLDivElement>(null);
  const [sel, setSel] = useState<string | undefined>();
  const [band, setBand] = useState<{ from: number; to: number } | undefined>();
  const [opened, setOpened] = useState<ReadonlySet<string>>(new Set());
  const toggle = (id: string) => setOpened((s) => (s.has(id) ? new Set([...s].filter((x) => x !== id)) : new Set([...s, id])));
  const narrow = typeof window !== 'undefined' && window.innerWidth < 640;
  const perMin = narrow ? 2.4 : 3;
  const clock = clockOf(m.zone);
  const min = minutesIn(m.day, m.zone);
  const acts = activityOf(m.fold.chapters);
  const nowAt = now ? min(now) : undefined;
  const l = lineOf(acts, min, perMin, nowAt);
  const line = TOP + (l.tiers - 1) * TIER + 50;
  const height = line + 34 + l.rows * ROW + 10;
  const width = DAY_MIN * perMin;
  const chapterOf = (at: number) => m.fold.chapters.findIndex((c) => min(c.end) >= at);

  const brush = useCallback(() => {
    const r = reel.current;
    if (!r) return;
    const box = r.getBoundingClientRect();
    const seen = [...r.querySelectorAll<HTMLElement>('.dd-chap')].filter((c) => {
      const b = c.getBoundingClientRect();
      return b.right > box.left + 20 && b.left < box.right - 20;
    });
    if (!seen.length) return setBand(undefined);
    setBand({ from: Math.min(...seen.map((c) => min(c.dataset['at']!))), to: Math.max(...seen.map((c) => min(c.dataset['end']!))) });
    // The day and its zone make `min`, and the cards carry their own times.
  }, [m.day, m.zone]);

  // The dialog shows before anything is measured, or the line has no width to scroll. Today opens on now, with
  // the now card at the reel's right edge and the day so far to its left; a past day on its working hours and first card.
  useLayoutEffect(() => {
    const d = ref.current;
    if (!open) {
      if (d?.open) d.close();
      return;
    }
    if (d && !d.open) d.showModal?.();
    const s = lineBox.current;
    if (s) s.scrollLeft = nowAt !== undefined ? nowAt * perMin - s.clientWidth * 0.6 : (WORK_FROM - 45) * perMin;
    const r = reel.current;
    const target = nowAt !== undefined ? r?.querySelector<HTMLElement>('.dd-chap.nowc') : null;
    if (r) r.scrollLeft = target ? Math.max(0, r.scrollLeft + target.getBoundingClientRect().right - r.getBoundingClientRect().right + 24) : 0;
    setSel(undefined);
    setOpened(new Set());
    brush();
    // Keyed on opening and the day alone: the read each minute must not move the view.
  }, [open, m.day]);

  const pick = (n: Node) => {
    setSel((s) => (s === n.id ? undefined : n.id));
    const i = chapterOf(n.at);
    const r = reel.current;
    const card = r?.querySelectorAll<HTMLElement>('.dd-chap:not(.nowc)')[i];
    if (card && r) r.scrollTo({ left: r.scrollLeft + card.getBoundingClientRect().left - r.getBoundingClientRect().left - 24, behavior: 'smooth' });
  };
  const selAt = l.nodes.find((n) => n.id === sel)?.at;
  const onChapter = selAt === undefined ? -1 : chapterOf(selAt);

  const cards: ReactNode[] = [];
  let placed = !now;
  m.fold.chapters.forEach((c, i) => {
    if (!placed && now && Date.parse(c.at) > Date.parse(now)) {
      cards.push(<NowCard key="now" m={m} now={now} clock={clock} />);
      placed = true;
    }
    cards.push(<ChapterCard key={`${c.kind}${c.at}`} c={c} i={i} m={m} now={now} on={i === onChapter} read={read} folds={{ open: opened, toggle }} clock={clock} />);
  });
  if (!placed && now) cards.push(<NowCard key="now" m={m} now={now} clock={clock} />);
  const c = m.fold.counts;
  const hint = [c.talks ? plural(c.talks, 'conversation') : '', c.in ? `${c.in}\u00a0in` : '', c.out ? `${c.out}\u00a0sent` : '', c.closed ? `${c.closed}\u00a0closed` : ''].filter(Boolean).join(', ');

  return (
    <dialog className="dd-full" ref={ref} aria-label={`Your day, ${m.label}`} onClose={close}>
      {open ? (
        <div className="dd-fd">
          <header className="dd-fh">
            <div>
              <p className="td-rk">Your day</p>
              <h2>{m.today ? 'Today' : m.label}</h2>
              {hint ? <p className="dd-fc">{hint}</p> : null}
            </div>
            <span className="td-arrows">
              <button type="button" className="td-arrow" aria-label="The day before" onClick={() => step(m.prev)}>
                <Icon name="left" size={14} />
              </button>
              <button type="button" className="td-arrow" aria-label="The day after" disabled={!m.next} onClick={() => m.next && step(m.next)}>
                <Icon name="right" size={14} />
              </button>
            </span>
            <button type="button" className="td-x" aria-label="Close the full day" onClick={close}>
              <Icon name="close" size={14} />
            </button>
          </header>
          <div className="dd-lscroll" ref={lineBox}>
            <div className="dd-line" style={{ width, height, '--y': `${line}px` } as CSSProperties}>
              <i className="dd-off" style={{ left: 0, width: WORK_FROM * perMin }} />
              <i className="dd-off" style={{ left: WORK_TO * perMin, right: 0 }} />
              {Array.from({ length: 24 }, (_, h) => (
                <span key={h}>
                  <i className="dd-hr" style={{ left: h * 60 * perMin }} />
                  <span className={`dd-hl${h * 60 >= WORK_FROM && h * 60 < WORK_TO ? ' work' : ''}${h ? '' : ' dd-h0'}`} style={{ left: h * 60 * perMin }}>
                    {hourWord(h)}
                  </span>
                </span>
              ))}
              {band ? <i className="dd-band" style={{ left: band.from * perMin - 6, width: Math.max(12, (band.to - band.from) * perMin + 12) }} /> : null}
              <i className="dd-axisline" />
              {nowAt !== undefined && now ? (
                <>
                  <i className="dd-later" style={{ left: nowAt * perMin }} />
                  <i className="dd-now" style={{ left: nowAt * perMin }}>
                    <b>Now {clock(now)}</b>
                  </i>
                </>
              ) : null}
              {l.quiet.map((q) => (
                <span key={q.from} className="dd-quiet" style={{ left: ((q.from + q.to) / 2) * perMin }}>
                  {minutesWord(q.to - q.from)} quiet
                </span>
              ))}
              {l.nodes
                .filter((n) => n.talk)
                .map((n) => (
                  <i key={`s${n.id}`} className={`dd-span dk-${n.kind}${nowAt !== undefined && n.at > nowAt ? ' later' : ''}`} style={{ left: n.at * perMin, width: Math.max(4, (n.to - n.at) * perMin), top: line - Math.min(n.lane, LANES) * LANE }} />
                ))}
              {l.nodes.map((n) => (
                <LineNode key={n.id} n={n} x={n.at * perMin} y={n.talk ? line - Math.min(n.lane, LANES) * LANE : line - 50 - n.tier * TIER} line={line} selected={sel === n.id} later={nowAt !== undefined && n.at > nowAt} just={n.items[0]!.id === m.fold.justEnded} pick={() => pick(n)} clock={clock} />
              ))}
            </div>
          </div>
          <div className="dd-reel" ref={reel} onScroll={brush}>
            {cards.length ? cards : <p className="td-note">{m.today ? 'Nothing yet today.' : 'Nothing that day.'}</p>}
          </div>
        </div>
      ) : null}
    </dialog>
  );
}
