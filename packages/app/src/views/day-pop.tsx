/**
 * The card a mark on Your day opens: over the ribbon, at the mark, its
 * arrow on it. It opens below the mark, or above when there is no room
 * below, and stays inside the day's box. It closes on Escape, on a press
 * anywhere but a mark or itself, or on its own close button; Escape gives
 * focus back to the mark. Each kind says what a person needs to act on it:
 * a meeting its app and Join, a mail its marks and what became of it, a
 * Teams chat its messages, read live as the person and never kept, an
 * ask how long it waited and how it was settled (`day-cards.tsx`), and a call
 * to a queue who called and what is owed them (`day-call-card.tsx`).
 */
import { useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import { isSaid } from '../../../hub/src/day/activity.ts';
import type { Activity } from '../../../hub/src/day/activity.ts';
import type { DayModel } from '../../../hub/src/day/model.ts';
import { Icon } from '../kit/icon.tsx';
import { pulseMark } from './day-pulse.tsx';
import { STANDS, byStand, standMark } from './day-agents.tsx';
import { Ask, Closed, Head, MailIn, MailOut, Made, Run, Said, Talk } from './day-cards.tsx';
import { QueueCall } from './day-call-card.tsx';
import { ItemRow, KIND, MADE, clockOf, madeCount, plural, spanOf, talkName } from './day-bits.tsx';

/** The gap between a mark and its card, and the least room the card keeps from the box's edge, in pixels. */
const GAP = 10;
const EDGE = 8;
/** How far left of the mark's middle the card starts, so its arrow sits near its left edge. */
const LEAD = 40;

export interface Picked {
  readonly id: string;
  readonly el: HTMLElement;
  readonly items: readonly Activity[];
}

/** How many things a card lists, in words. */
function manyWord(items: readonly Activity[]): string {
  const { kind, made } = items[0]!;
  if (kind === 'made') return `${madeCount(items)} ${MADE[made ?? 'delivery'].many}`;
  return `${items.length} ${kind === 'mail-in' ? 'mails came in' : KIND[kind].many}`;
}

type Read = (a: Activity) => void;

/** What a card says: one thing in full, or a few as rows; a run or a call among them opens in full in its place. */
function Body({ p, m, now, read, all }: { readonly p: Picked; readonly m: DayModel; readonly now: string | undefined; readonly read: Read; readonly all: ReadonlyMap<string, Activity> }) {
  const [one, setOne] = useState<Activity | undefined>();
  const clock = clockOf(m.zone, true);
  const span = spanOf(m.zone);
  const bar = pulseMark(p.id);
  const stand = standMark(p.id);
  const rows = (items: readonly Activity[]) => (
    <ul className="dd-list">
      {items.map((a) => (
        <ItemRow key={a.id} a={a} clock={clockOf(m.zone)} {...(a.phone || (a.kind === 'run' && !bar) ? { open: () => setOne(a) } : {})} />
      ))}
    </ul>
  );
  if (one)
    return (
      <>
        <button type="button" className="rb-sl rb-up" onClick={() => setOne(undefined)}>
          <Icon name="left" size={11} />
          Back to the list
        </button>
        <One a={one} m={m} now={now} read={read} all={all} />
      </>
    );
  if (bar) {
    const events = (m.pulse?.bins ?? []).filter(([x]) => x >= bar.from && x < bar.to).reduce((n, b) => n + b[1], 0);
    const from = new Date(bar.from * 60_000).toISOString();
    return (
      <>
        <Head k="run" icon="bot" word="Agents at work" at={bar.to - bar.from > 1 ? span(from, new Date(bar.to * 60_000).toISOString()) : clock(from)} />
        <p className="rb-pm">{plural(events, 'event')}: tool calls, prompts, and replies</p>
        {rows(p.items)}
      </>
    );
  }
  if (stand)
    return (
      <>
        <Head k={`r-${stand}`} icon="bot" word={STANDS.find((s) => s.run === stand)!.word(p.items.length)} />
        {rows([...p.items].sort(byStand))}
      </>
    );
  const talk = p.id.startsWith('while:') ? all.get(p.id.slice('while:'.length)) : undefined;
  if (talk)
    return (
      <>
        <Head k={talk.kind} icon={KIND[talk.kind].icon} word={`While ${talkName(talk)} ran`} at={span(talk.at, talk.end ?? talk.at)} />
        {rows([...p.items].sort((x, y) => Date.parse(x.at) - Date.parse(y.at)))}
      </>
    );
  const a = p.items[0]!;
  if (p.items.every(isSaid) && p.items.every((i) => i.conv === a.conv && i.kind === a.kind)) return <Said items={p.items} all={all} m={m} />;
  if (p.items.length > 1 && p.items.every((i) => i.kind === 'made' && (i.group ?? i.id) === (a.group ?? a.id))) return <Made items={p.items} all={all} clock={clock} />;
  if (p.items.length > 1)
    return (
      <>
        <Head k={a.kind} icon={KIND[a.kind].icon} word={`${manyWord(p.items)}, ${[...new Set([clock(a.at), clock(p.items.at(-1)!.at)])].join(' to ')}`} />
        {rows(p.items)}
      </>
    );
  return <One a={a} m={m} now={now} read={read} all={all} />;
}

/** One thing in full. */
function One({ a, m, now, read, all }: { readonly a: Activity; readonly m: DayModel; readonly now: string | undefined; readonly read: Read; readonly all: ReadonlyMap<string, Activity> }) {
  const clock = clockOf(m.zone, true);
  switch (a.kind) {
    case 'meeting':
    case 'call':
    case 'entry':
      return <Talk a={a} m={m} now={now} all={all} read={read} />;
    case 'mail-in':
      return <MailIn a={a} all={all} clock={clock} now={now} />;
    case 'mail-out':
      return <MailOut a={a} all={all} clock={clock} />;
    case 'said-in':
    case 'said-out':
      return <Said items={[a]} all={all} m={m} />;
    case 'asked':
      return <Ask a={a} m={m} now={now} />;
    case 'closed':
      return <Closed a={a} clock={clock} />;
    case 'made':
      return <Made items={[a]} all={all} clock={clock} />;
    case 'phone':
      return <QueueCall a={a} m={m} now={now} />;
    case 'run':
      return <Run a={a} m={m} all={all} now={now} />;
  }
}

/** The card, placed over the ribbon at its mark; `tick` moves it when the strip scrolls. */
export function Pop({ box, p, m, now, read, all, close, tick }: { readonly box: HTMLElement; readonly p: Picked; readonly m: DayModel; readonly now: string | undefined; readonly read: (a: Activity) => void; readonly all: ReadonlyMap<string, Activity>; readonly close: () => void; readonly tick: number }) {
  const ref = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState<{ left: number; top: number; up: boolean; ax: number } | null>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const b = box.getBoundingClientRect();
    const r = p.el.getBoundingClientRect();
    const w = el.offsetWidth;
    const h = el.offsetHeight;
    const cx = r.left + r.width / 2 - b.left;
    const left = Math.max(EDGE, Math.min(b.width - w - EDGE, cx - LEAD));
    const below = r.bottom - b.top + GAP;
    const above = r.top - b.top - h - GAP;
    // Below the mark unless the page has no room for it there and the box has room above.
    const up = r.bottom + GAP + h > window.innerHeight && above >= 0;
    setAt({ left, top: up ? above : below, up, ax: Math.max(14, Math.min(w - 26, cx - left - 6)) });
  }, [box, p, tick]);
  const a = p.items[0]!;
  const label = pulseMark(p.id) ? 'Agents at work' : (p.el.getAttribute('aria-label') ?? (p.items.length > 1 ? manyWord(p.items) : talkName(a)));
  return (
    <div ref={ref} className={`rb-pop dk-${a.kind}${at?.up ? ' up' : ''}`} role="dialog" aria-label={label} style={{ left: at?.left ?? 0, top: at?.top ?? 0, visibility: at ? 'visible' : 'hidden', '--ax': `${at?.ax ?? 40}px` } as CSSProperties}>
      <button type="button" className="td-x rb-px" aria-label="Close" onClick={close}>
        <Icon name="close" size={13} />
      </button>
      <Body p={p} m={m} now={now} read={read} all={all} />
    </div>
  );
}
