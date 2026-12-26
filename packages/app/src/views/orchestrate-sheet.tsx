/**
 * The move sheet (VAN-3180, VAN-0032): Stop, Swap, and Shelf on a sprint,
 * an epic, or an item. It takes the tray's place and says, before anything
 * moves, what stops, what is kept, what starts, what the builder limits
 * become, and where the thing goes; then it does it through the hub's own
 * verbs and says what it did. A Stop is a pause (VAN-3211): an item
 * stopped pauses in every order that carries it, and a sprint stopped
 * stays running with its work paused, until a person starts it again.
 * Nothing starts by itself: a thing shelved comes back to its place when
 * its day comes or its item ends, and its owner starts it.
 */
import { WriteError } from '../kit/controls.tsx';
import { useEffect, useState } from 'react';
import type { ScheduleCard, ScheduleProgram } from '@vantage/layout';
import { cardGroup, manned } from '@vantage/layout/groups';
import type { ZoomSprint } from '../../../hub/src/tracking/zoom-read.ts';
import { fetchPage, send } from '../lib/api.ts';
import { moveBy, SheetContext, shelve, useSheet, useSteps, type SheetAsk } from './orchestrate-acts.tsx';
import { bringBack } from './orchestrate-tray.tsx';
import { and, boardOf, byLineup, cardOf, dayWords, draftsOf, epicsIn, partNote, sprintCards, starts, type Board } from './orchestrate-model.ts';

const enc = encodeURIComponent;
const plural = (n: number, w: string): string => `${n} ${w}${n === 1 ? '' : 's'}`;
const nameOf = (c: ScheduleCard): string => c.short ?? c.title;

/** A builder is on it, or is on its way. */
const moving = (c: ScheduleCard): boolean => !!c.live || starts(c);

type Goes = 'pause' | 'day' | 'until' | 'owner';

interface Swap {
  readonly key: string;
  readonly name: string;
  readonly sprint: boolean;
  /** What starts when it is picked, in words. */
  readonly starts: string;
}

/** What the sheet works on, read from the board. */
interface Subject {
  readonly key: string;
  readonly href?: string;
  /** Its name in a sentence, and to start one. */
  readonly full: string;
  readonly short: string;
  readonly live: readonly ScheduleCard[];
  readonly stops: string;
  readonly knock: string;
  readonly kept: readonly string[];
  readonly swaps: readonly Swap[];
  readonly limit: (swap?: Swap) => string;
  readonly pause: string;
  /** What the done panel says of it once paused. */
  readonly paused: string;
  /** Another order carries its work and may start it again. */
  readonly carrier?: string;
  /** The order of its own that Stop stops. */
  readonly own?: string;
  /** The sprint the sheet works on, when it works on one. */
  readonly sprint?: ZoomSprint;
}

/** The builders one program holds at once, now and after the stop. */
function limitOf(p: ScheduleProgram | undefined, freed: readonly ScheduleCard[], kind: 'order' | 'walk-in', swap?: Swap): string {
  if (!p) return 'No builder limit is read for it.';
  const at = p.lanes.filter((l) => l.kind === kind && manned(l)).length;
  const of = kind === 'order' ? p.cap : p.walkins;
  const word = kind === 'order' ? 'sprint work' : 'one item at a time';
  const after = Math.max(0, at - freed.filter((c) => p.lanes.some((l) => l.kind === kind && l.cards.includes(c.key))).length);
  const cap = of !== undefined ? ` of ${of}` : '';
  if (swap) return `${p.name}, ${word}: ${at}${cap} now. ${swap.name} takes the slots it frees, as the limit lets it.`;
  return `${p.name}, ${word}: ${at}${cap} now, ${after}${cap} after.${after < at ? ` The ${after === 0 ? 'slots stay' : 'slots it frees stay'} free until you start something.` : ''}`;
}

const programOf = (b: Board, keys: readonly string[]): ScheduleProgram | undefined => b.programs.find((p) => keys.some((k) => p.cards[k]));

/** The open work outside a set that waits on something in it. */
function knockOf(b: Board, inside: ReadonlySet<string>, none: string): string {
  const out = b.programs.flatMap((p) => Object.values(p.cards).filter((c) => !inside.has(c.key) && c.waitsOn.some((k) => inside.has(k))).map(nameOf));
  return out.length ? `${and(out.slice(0, 3))}${out.length > 3 ? `, and ${out.length - 3} more,` : ''} keep${out.length === 1 ? 's' : ''} waiting on it.` : none;
}

function stopsLine(b: Board, live: readonly ScheduleCard[]): string {
  if (!live.length) return 'No builder is on it now.';
  const coming = live.filter((c) => !c.live);
  const at = live.filter((c) => c.live);
  // A builder not here yet does not come, and a start in line leaves it.
  const never = coming.length ? [coming.length > 1 ? `${coming.length} starts end before their builders come` : coming[0]!.starting?.step === 'opening' ? `Its builder, ${partNote(b, coming[0]!).says.replace(/^S/, 's')}, does not come` : 'No builder is on it yet, and its start leaves the line'] : [];
  if (!at.length) return never[0]!;
  const who = at.map((c) => b.programs.flatMap((p) => p.lanes).find((l) => l.cards.includes(c.key))?.builder?.name ?? nameOf(c));
  return [`${plural(at.length, 'builder')} stop${at.length === 1 ? 's' : ''}: ${and(who)}`, ...never].join('. ');
}

function subjectOf(b: Board, a: SheetAsk): Subject | undefined {
  const m = b.m;
  if (a.on === 'sprint') {
    const s = m.sprints.find((x) => x.key === a.key);
    if (!s) return undefined;
    const cards = sprintCards(b, s.key);
    const live = cards.filter(moving);
    const p = programOf(b, cards.map((c) => c.key));
    // The sprint's own page reads what its Stop stops; the board's cards stand in where the page is not read.
    const f = m.plan?.key === s.key ? m.plan.sprint : undefined;
    const stop = f?.stop;
    const building = stop ? stop.building : live.map(nameOf);
    const asks = stop?.asks ?? [];
    const shipped = stop?.shipped ?? s.shipped;
    const open = stop?.open ?? Math.max(0, s.items - s.shipped);
    const swaps = (f ? f.swaps.map((x) => ({ key: x.key, name: x.title })) : draftsOf(b, s.lane).filter((x) => x.key !== s.key).map((x) => ({ key: x.key, name: x.title }))).map((x) => ({ ...x, sprint: true, starts: 'its free items start now, as builders free up' }));
    return {
      key: s.key,
      href: s.href,
      full: `the ${s.title}`,
      short: `The ${s.title}`,
      live,
      stops: building.length ? `${plural(building.length, 'builder')} stop${building.length === 1 ? 's' : ''}: ${and(building)}` : 'No builder is on it now.',
      knock: asks.length === 1 ? `Its open question, ${asks[0]}, stays in your Inbox.` : asks.length ? `Its ${asks.length} open questions stay in your Inbox.` : knockOf(b, new Set(cards.map((c) => c.key)), 'Nothing outside it waits on its work.'),
      kept: ['Its work so far is kept, and picks up where it left off', shipped ? `${plural(shipped, 'item')} that shipped stay${shipped === 1 ? 's' : ''} shipped` : 'Nothing in it has shipped yet, so nothing is undone'],
      swaps,
      limit: (w) => limitOf(p, live, 'order', w),
      pause: 'Paused: it stays a running sprint with nobody on it',
      paused: `is paused. Its ${plural(open, 'open item')} wait in it, and nobody is on them. Start it again to go on.`,
      sprint: s,
    };
  }
  if (a.on === 'epic') {
    const e = b.epics.find((x) => x.stream.key === a.key);
    if (!e) return undefined;
    const live = e.run.filter(moving);
    const done = e.counts.shipped ?? 0;
    const swaps = epicsIn(b)
      .filter((x) => x.stream.key !== e.stream.key && x.group === 'ready')
      .sort(byLineup)
      .slice(0, 3)
      .map((x) => ({ key: x.stream.key, name: x.stream.short ?? x.stream.title, sprint: false, starts: 'its free parts start now, as the limit lets them' }));
    return {
      key: e.stream.key,
      ...(e.stream.url ? { href: e.stream.url } : {}),
      full: e.stream.title,
      short: e.stream.short ?? e.stream.title,
      live,
      stops: stopsLine(b, live),
      knock: knockOf(b, new Set(e.run.map((c) => c.key)), 'Nothing else waits on its open parts.'),
      kept: [...(done ? [`${plural(done, 'part')} that shipped stay${done === 1 ? 's' : ''} shipped`] : []), 'Work so far on its open parts is kept'],
      swaps,
      limit: (w) => limitOf(e.program, live, e.sprint ? 'order' : 'walk-in', w),
      pause: e.ord ? `Paused: it keeps place ${e.ord} in your lineup, nobody on it` : 'Paused: it keeps its place, nobody on it',
      paused: 'is paused. Nobody is on it.',
      ...(e.sprint ? { carrier: `Its parts run in the ${e.sprint.title}, which may start them again when a builder is free. Shelve it to keep it off.` } : {}),
      ...(m.orders[e.stream.key] ? { own: m.orders[e.stream.key] } : {}),
    };
  }
  const c = cardOf(b, a.key);
  if (!c) return undefined;
  const live = moving(c) ? [c] : [];
  const sprint = c.plan ? m.sprints.find((s) => s.key === c.plan) : undefined;
  const near = (sprint ? sprintCards(b, sprint.key) : b.programs.flatMap((p) => Object.values(p.cards)).filter((x) => x.stream && x.stream === c.stream)).filter((x) => x.key !== c.key && !x.live && !starts(x) && cardGroup(x, b.yours) === 'ready');
  const p = programOf(b, [c.key]);
  return {
    key: c.key,
    ...(c.url ? { href: c.url } : {}),
    full: nameOf(c),
    short: nameOf(c),
    live,
    stops: stopsLine(b, live),
    knock: knockOf(b, new Set([c.key]), 'Nothing else waits on it.'),
    kept: ['Its work so far is kept, and picks up where it left off'],
    swaps: near.slice(0, 3).map((x) => ({ key: x.key, name: nameOf(x), sprint: false, starts: `it starts now${sprint ? `, in the ${sprint.title}` : ''}` })),
    limit: (w) => limitOf(p, live, sprint ? 'order' : 'walk-in', w),
    pause: sprint ? `Paused: it stays in the ${sprint.title}, nobody on it` : 'Paused: nobody on it',
    paused: sprint ? `is paused in the ${sprint.title}. Nobody is on it until you start it again.` : 'is paused. Nobody is on it until you start it again.',
  };
}

const now = (): string => new Date().toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZoneName: 'short' });

interface Done {
  readonly at: string;
  readonly lines: readonly string[];
  readonly shelved: boolean;
}

/** The move sheet, in the tray's place. */
export function Sheet({ b }: { readonly b: Board }) {
  const { ask, open } = useSheet();
  const steps = useSteps();
  const [pick, setPick] = useState<string | undefined>(undefined);
  const [goes, setGoes] = useState<Goes | undefined>(undefined);
  const [day, setDay] = useState('');
  const [until, setUntil] = useState('');
  const [done, setDone] = useState<Done | null>(null);
  if (!ask) return null;
  const x = subjectOf(b, ask);
  const kind = ask.kind;
  if (!x)
    return (
      <div className="oz-sheet">
        <h3>It is not open here</h3>
        <p>It may have finished, or it is not one you may see on this page.</p>
        <div className="go">
          <button type="button" className="btn quiet" onClick={() => open(null)}>
            Close
          </button>
        </div>
      </div>
    );
  const swap = kind === 'swap' ? (x.swaps.find((s) => s.key === pick) ?? x.swaps[0]) : undefined;
  const untils = [...epicsIn(b).filter((e) => e.stream.key !== x.key && e.group !== 'shipped').sort(byLineup).slice(0, 8).map((e) => ({ key: e.stream.key, name: `${e.stream.short ?? e.stream.title} ships` })), ...b.m.sprints.filter((s) => s.state === 'running' && s.key !== x.key).map((s) => ({ key: s.key, name: `the ${s.title} closes` }))];
  const options: readonly { readonly id: Goes; readonly text: string }[] =
    kind === 'shelf'
      ? [{ id: 'day', text: 'Shelf it, until a day…' }, { id: 'until', text: 'Shelf it, until something ships…' }, { id: 'owner', text: 'Shelf it, and only I bring it back' }]
      : kind === 'swap' && swap
        ? [{ id: 'until', text: `Shelf it, until ${swap.sprint ? `the ${swap.name} closes` : `${swap.name} ships`}` }, { id: 'pause', text: x.pause }, { id: 'owner', text: 'Shelf it, and only I bring it back' }]
        : [{ id: 'pause', text: x.pause }, { id: 'day', text: 'Shelf it, until a day…' }, { id: 'owner', text: 'Shelf it, and only I bring it back' }];
  const chosen = goes && options.some((o) => o.id === goes) ? goes : options[0]!.id;
  const untilKey = kind === 'swap' && chosen === 'until' ? swap?.key : until || untils[0]?.key;
  const ready = !(chosen === 'day' && !/^\d{4}-\d{2}-\d{2}$/.test(day)) && !(chosen === 'until' && !untilKey) && !(kind === 'swap' && !swap);
  const comes = chosen === 'day' ? `it comes back ${dayWords(day)}` : chosen === 'until' ? `it comes back when ${kind === 'swap' && swap ? (swap.sprint ? `the ${swap.name} closes` : `${swap.name} ships`) : (untils.find((u) => u.key === untilKey)?.name ?? untilKey)}` : 'only you bring it back';

  const run = (): void =>
    void steps
      .run(async () => {
        const note = kind === 'swap' && swap ? `Swapped for ${swap.name}, from Orchestrate.` : kind === 'shelf' ? `Shelved from Orchestrate: ${comes}.` : 'Stopped from Orchestrate.';
        const running = ask.on === 'sprint' && x.sprint?.state === 'running';
        // A running sprint's abort is its Stop; an item's abort pauses it in every order that carries it; an epic's own order stops, and each live part pauses.
        if (running) await send('POST', `/api/v1/items/${enc(x.key)}/abort`, { note });
        else if (ask.on === 'item' && kind !== 'shelf') await send('POST', `/api/v1/items/${enc(x.key)}/abort`, { note });
        else if (kind !== 'shelf' || x.live.length) {
          if (x.own) await moveBy(x.own, (mv) => mv.toClass === 'parked', note, 'stopped');
          for (const c of x.live) await send('POST', `/api/v1/items/${enc(c.key)}/abort`, { note });
        }
        if (swap) await (swap.sprint ? send('POST', `/api/v1/items/${enc(swap.key)}/move`, { to: 'running' }) : send('PUT', '/api/v1/items', { item: swap.key, start: 'anyway' }));
        const shelved = chosen !== 'pause';
        if (shelved) {
          // Only a draft goes on the shelf: a running sprint, its work paused, goes back to a draft first.
          if (running) await moveBy(x.key, (mv) => mv.to === 'draft', note, 'set back to a draft');
          await shelve(x.key, chosen === 'day' ? day : chosen === 'until' ? untilKey! : 'owner', note);
        }
        const stopped = x.live.length ? x.stops.replace(/ stops?:/, ' stopped:') : '';
        setDone({
          at: now(),
          shelved,
          lines: [
            stopped ? `${stopped}. ${x.kept.join('. ')}.` : `${x.kept.join('. ')}.`,
            ...(swap ? [`${swap.name}: ${swap.starts.replace(/ start(s)? now/, ' started').replace(/ start in/, ' start in')}.`] : []),
            shelved ? `${x.short} is on the shelf, and ${comes}. It returns to its place, and you are told. It never starts by itself.` : `${x.short} ${x.paused}`,
          ],
        });
      })
      .then(() => undefined);

  if (done)
    return (
      <div className="oz-sheet">
        <h3>{swap ? `Swapped ${x.full} for ${swap.name}` : kind === 'shelf' ? `Shelved ${x.full}` : `Stopped ${x.full}`}</h3>
        <div className="oz-done">
          <b>Done at {done.at}.</b>
          {done.lines.map((l) => (
            <span key={l}>{l}</span>
          ))}
        </div>
        <WriteError text={steps.error ?? null} />
        <div className="oz-tfoot">
          {x.href ? (
            <a className="more" href={x.href}>
              Open it
            </a>
          ) : null}
          <span className="sp" />
          {done.shelved ? (
            <button type="button" className="btn" disabled={steps.busy} onClick={() => void steps.run(() => bringBack({ key: x.key })).then((ok) => ok && open(null))}>
              Bring it back now
            </button>
          ) : (
            <button type="button" className="btn" onClick={() => open(null)}>
              Close
            </button>
          )}
        </div>
      </div>
    );

  const head = kind === 'swap' ? `Swap ${x.full} for…` : kind === 'shelf' ? `Shelf ${x.full}?` : `Stop ${x.full}?`;
  return (
    <div className="oz-sheet">
      <h3>{head}</h3>
      {kind === 'swap' ? (
        x.swaps.length ? (
          <div className="opt" role="radiogroup" aria-label="Swap for">
            {x.swaps.map((s) => (
              <label key={s.key} className={s.key === swap?.key ? 'on' : ''}>
                <input type="radio" name="oz-swap" checked={s.key === swap?.key} onChange={() => setPick(s.key)} />
                <i />
                {s.name}
              </label>
            ))}
          </div>
        ) : (
          <p>Nothing here is ready to take its place.</p>
        )
      ) : null}
      {kind !== 'shelf' || x.live.length ? (
        <div className="sec">
          <h4>What stops</h4>
          <span className="r" style={{ '--c': 'var(--group-ready)' } as React.CSSProperties}>
            {x.stops}
          </span>
          <span className="r">{x.knock}</span>
          {x.carrier && chosen === 'pause' ? <span className="r">{x.carrier}</span> : null}
        </div>
      ) : null}
      <div className="sec">
        <h4>What is kept</h4>
        {x.kept.map((t) => (
          <span key={t} className="r" style={{ '--c': 'var(--group-shipped)' } as React.CSSProperties}>
            {t}
          </span>
        ))}
      </div>
      <div className="sec">
        <h4>What starts</h4>
        <span className="r" style={{ '--c': 'var(--group-building)' } as React.CSSProperties}>
          {swap ? `${swap.name}: ${swap.starts}` : 'Nothing starts by itself.'}
        </span>
      </div>
      {kind !== 'shelf' || x.live.length ? (
        <div className="sec">
          <h4>Builder limits</h4>
          <span className="r">{x.limit(swap)}</span>
        </div>
      ) : null}
      <div className="sec">
        <h4>Where {ask.on === 'sprint' ? x.full : x.short} goes</h4>
        <div className="opt" role="radiogroup" aria-label="Where it goes">
          {options.map((o) => (
            <label key={o.id} className={o.id === chosen ? 'on' : ''}>
              <input type="radio" name="oz-goes" checked={o.id === chosen} onChange={() => setGoes(o.id)} />
              <i />
              {o.text}
              {o.id === 'day' && chosen === 'day' ? <input type="date" aria-label="The day it comes back" value={day} onChange={(e) => setDay(e.target.value)} /> : null}
              {o.id === 'until' && chosen === 'until' && kind === 'shelf' ? (
                <select aria-label="What brings it back" value={untilKey ?? ''} onChange={(e) => setUntil(e.target.value)}>
                  {untils.map((u) => (
                    <option key={u.key} value={u.key}>
                      {u.name}
                    </option>
                  ))}
                </select>
              ) : null}
            </label>
          ))}
        </div>
      </div>
      <WriteError text={steps.error ?? null} />
      <div className="go">
        <button type="button" className={`btn ${kind === 'stop' ? 'danger' : 'primary'}`} disabled={steps.busy || !ready} onClick={run}>
          {kind === 'swap' ? 'Swap' : kind === 'shelf' ? 'Shelf' : 'Stop'}
        </button>
        <button type="button" className="btn quiet" onClick={() => open(null)}>
          Cancel
        </button>
      </div>
    </div>
  );
}

/**
 * The same sheet from a page outside Orchestrate, such as a sprint's own
 * page: it reads Orchestrate zoomed to the thing, the board the sheet
 * works from, so a Stop, a Swap, or a Shelf asks and acts the same way
 * whichever page it was pressed on.
 */
export function SheetAt({ board, ask, close }: { readonly board: string; readonly ask: SheetAsk; readonly close: () => void }) {
  const [b, setB] = useState<Board | 'none' | null>(null);
  useEffect(() => {
    const c = new AbortController();
    setB(null);
    fetchPage(board, c.signal)
      .then((f) => {
        const zoom = f.kind === 'page' && f.model.view.kind === 'map' ? f.model.view.zoom : undefined;
        setB(zoom?.board ? boardOf({ ...zoom, ...zoom.board }) : 'none');
      })
      .catch(() => void (c.signal.aborted || setB('none')));
    return () => c.abort();
  }, [board]);
  return (
    <div className="sz-ask">
      {b === null ? (
        <p className="muted">Reading what it would stop…</p>
      ) : b === 'none' ? (
        <div className="oz-sheet">
          <h3>The sheet could not be read</h3>
          <p>Open it from Orchestrate, or try again.</p>
          <div className="go">
            <button type="button" className="btn quiet" onClick={close}>
              Close
            </button>
          </div>
        </div>
      ) : (
        <SheetContext.Provider value={{ ask, open: (a) => void (a ? undefined : close()) }}>
          <Sheet b={b} />
        </SheetContext.Provider>
      )}
    </div>
  );
}
