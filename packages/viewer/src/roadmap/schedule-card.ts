/**
 * One card on the Schedule (VAN-3166), on a laptop and on a phone: its
 * rank and key, its title, its size and time, what it waits on and how
 * many it frees, and for the card at work how long it has worked and
 * whether its builder went quiet. Its bar spans the likely to the late
 * time, with a tick at likely, and turns amber past likely and red past
 * late. A label shows only when it says
 * something, as plain words, never a pill. A critical card and a stuck
 * one stand out by their edge.
 */
import { minutesText, QUIET_SHOWN, startingWords, timeText, type ScheduleCard, type ScheduleLane, type ScheduleProgram } from '@vantage/layout/core';
import { h } from '../dom.ts';
import { pickBox, type Picks } from './pick.ts';

/** A clock time in the reader's own zone: 2:59 PM. */
export const clock = (iso: string): string => new Date(iso).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });

/** When a card starts, from now: "now", "starts in 54 m". */
export const startsWords = (c: ScheduleCard): string => (c.live ? 'now' : c.start < 1 ? 'next' : `starts in ${minutesText(c.start)}`);

/** What it waits on and how many it frees, always said. */
export const waitsWords = (c: ScheduleCard): string => `waits on ${c.waitsOn.length ? c.waitsOn.join(', ') : 'nothing'} · frees ${c.frees}`;

/** Its size and time: "S · 45 m to 1 h 12 m". */
export const sizeWords = (c: ScheduleCard): string => [c.size ?? 'no size', timeText(c.time)].join(' · ');

/** How a card at work stands against its size: under its likely time, past it, or past its late time. */
export type Pace = 'on' | 'over' | 'late';

/** The words of a card at work: how long it worked against its size, and how long its builder has been quiet. */
export interface LiveWords {
  readonly worked: string;
  readonly quiet?: string;
  readonly pace: Pace;
  /** How far the bar fills, as a share of the late time, at most 1. */
  readonly fill: number;
  /** Where the likely time sits on the bar, as a share of the late time. */
  readonly tick: number;
}

export function liveWords(c: ScheduleCard, now: number): LiveWords | undefined {
  if (!c.live) return undefined;
  const took = Math.max(0, (now - Date.parse(c.live.since)) / 60_000);
  const { likely } = c.time;
  const late = Math.max(c.time.late, likely);
  const pace: Pace = took > late ? 'late' : took > likely ? 'over' : 'on';
  const worked =
    pace === 'late' ? `At work ${minutesText(took)}, ${minutesText(took - late)} past its late ${minutesText(late)}`
    : pace === 'over' ? `At work ${minutesText(took)}, ${minutesText(took - likely)} past its likely ${minutesText(likely)}`
    : `At work ${minutesText(took)} of a likely ${minutesText(likely)}`;
  const quiet = c.live.waits ? `Waits for its person since ${clock(c.live.heard)}` : c.live.quiet >= QUIET_SHOWN ? `Quiet since ${clock(c.live.heard)}, ${minutesText(c.live.quiet)}` : undefined;
  return { worked, ...(quiet ? { quiet } : {}), pace, fill: late ? Math.min(1, took / late) : 0, tick: late ? likely / late : 1 };
}

export interface CardHost {
  /** Opens the card's sheet. */
  open(key: string): void;
  readonly now: number;
  /** The page's picks, when the reader may act on many items. */
  readonly picks?: Picks;
}

/** A card's face. `compact` is the phone's, which drops the waits line on cards past the first. */
export function scheduleCard(c: ScheduleCard, host: CardHost, opts: { readonly lane?: ScheduleLane; readonly compact?: boolean } = {}): HTMLElement {
  const el = h('article', `sc-card${c.live ? ' live' : ''}${c.live?.stuck ? ' stuck' : ''}${c.critical ? ' crit' : ''}`);
  el.dataset['key'] = c.key;
  el.tabIndex = 0;
  el.setAttribute('role', 'button');
  el.setAttribute('aria-label', `${c.key} ${c.title}, ${startsWords(c)}`);
  const top = h('div', 'sc-top');
  top.append(h('b', 'sc-rank', `#${c.rank}`), h('span', 'rm-key', c.key));
  if (opts.compact) top.appendChild(h('span', 'sc-when', startsWords(c)));
  if (host.picks) top.appendChild(pickBox(c.key, host.picks));
  el.append(top, h('b', 'sc-title', c.short ?? c.title), h('span', 'sc-line', sizeWords(c)));
  if (!opts.compact || c.live || c.waitsOn.length) el.appendChild(h('span', `sc-line${c.waitsOn.length ? ' waits' : ''}`, waitsWords(c)));
  const said = [...(c.critical ? ['On the critical path'] : []), ...(c.says ?? [])];
  if (said.length) el.appendChild(h('span', `sc-line${c.critical ? ' crit' : ''}`, said.join(' · ')));
  const live = liveWords(c, host.now);
  if (live) {
    const bar = h('i', `sc-bar ${live.pace}`);
    const fill = h('b');
    fill.style.width = `${Math.round(live.fill * 100)}%`;
    const tick = h('i', 'sc-likely');
    tick.style.left = `${Math.round(live.tick * 100)}%`;
    bar.append(fill, tick);
    const tone = c.live?.stuck || live.pace === 'late' ? ' bad' : live.pace === 'over' ? ' over' : '';
    el.append(bar, h('span', `sc-line${tone}`, live.worked));
    if (live.quiet) el.appendChild(h('span', `sc-line${c.live?.stuck ? ' bad' : ''}`, live.quiet));
  }
  const open = (e: Event): void => {
    if ((e.target as Element).closest('a,button,input')) return;
    host.open(c.key);
  };
  el.addEventListener('click', open);
  el.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      open(e);
    }
  });
  return el;
}

/** A lane's head: what it carries, its builder, and its likely and late end. */
export function laneHead(l: ScheduleLane, p: ScheduleProgram): HTMLElement {
  const el = h('div', 'sc-lane-head');
  if (l.kind === 'free') {
    el.append(h('b', 'sc-name', 'Free'), h('span', 'sc-who', l.held ? 'Held by the limit.' : 'No builder now. Drop work here.'));
    return el;
  }
  const kind = l.kind === 'started' ? 'Started' : 'Walk-in';
  el.appendChild(h('span', 'sc-kind', [kind, l.key].filter(Boolean).join(' · ')));
  const name = h(l.url ? 'a' : 'b', 'sc-name', l.title);
  if (l.url && name instanceof HTMLAnchorElement) name.href = l.url;
  el.appendChild(name);
  if (l.builder?.live) {
    const stuck = l.cards.some((k) => p.cards[k]?.live?.stuck);
    el.appendChild(h('span', `sc-who${stuck ? ' bad' : ''}`, `${l.builder.name} ${stuck ? 'looks stuck' : 'at work'}`));
  } else if (l.starting) el.appendChild(h('span', 'sc-who', startingWords(l.starting)));
  if (l.cards.length) el.appendChild(h('span', 'sc-sum', `${l.cards.length} to build · likely ${minutesText(l.likely)}, late ${minutesText(l.late)}`));
  return el;
}
