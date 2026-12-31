/**
 * When an item should be done, as its page leads with it (VAN-5044): a
 * heading in words, its range from today to the day it almost surely
 * lands, what the range rests on, and how often such a day held (VAN-3055). An item in review is done when it is
 * approved, so its heading says that, and its range is what happens only
 * if it is sent back; it counts from no work it waits on, since that work
 * is behind it.
 */
import type { KeyLinks } from '@vantage/model';
import type { Card } from '../tracking/read.ts';
import { dayOf, dayText } from '../day.ts';
import type { Prose } from './desk-stage-model.ts';
import { keyedHtml } from './decisions-page.ts';
import { named } from './marks.ts';
import { escapeHtml } from './html.ts';
import { REVIEW } from './orchestrate-work-model.ts';

/** The forecast as the page draws it. */
export interface ItemForecast {
  readonly head: string;
  /** The words beside the heading: the range in words, or what happens if it is sent back. */
  readonly sub?: string;
  /** Where the two days sit on a line from today, as shares of it, with their words. */
  readonly range?: { readonly likely: number; readonly surely: number; readonly likelyText: string; readonly surelyText: string };
  readonly basis: Prose;
  /** It waits on the reader's approval. */
  readonly review: boolean;
}

const DAY = 86_400_000;
const list = (parts: readonly string[]): string => (parts.length < 3 ? parts.join(' and ') : `${parts.slice(0, -1).join(', ')}, and ${parts[parts.length - 1]}`);
const dayMs = (day: string): number => Date.parse(`${day}T00:00:00Z`);

/** Whether an item stands in a review: in progress, in a state named for one. */
export const inReview = (c: Pick<Card, 'class' | 'state' | 'stateText'>): boolean => c.class === 'in-progress' && (REVIEW.test(c.state) || REVIEW.test(c.stateText));

/**
 * The forecast for an item that has one: its heading, its range from today
 * (the day it almost surely lands at four fifths of the line), and its
 * basis. `approves` says the reader holds the move that finishes it.
 */
export function forecastOf(c: Card, keys: KeyLinks, approves: boolean, today: string = dayOf()): ItemForecast | undefined {
  const o = c.outlook;
  if (!o) return undefined;
  const review = inReview(c);
  const likelyText = dayText(o.p50, today);
  const surelyText = dayText(o.p85, today);
  const span = Math.max(1, (dayMs(o.p85) - dayMs(today)) / DAY);
  const at = (d: string): number => Math.round(Math.min(1, Math.max(0, ((dayMs(d) - dayMs(today)) / DAY / span) * 0.8)) * 1000) / 1000;
  // A forecast that lands today has no line to draw: its words say it.
  const range = dayMs(o.p85) > dayMs(today) ? { range: { likely: at(o.p50), surely: at(o.p85), likelyText, surelyText } } : {};
  const words = o.p50 === o.p85 ? `almost surely by ${surelyText}` : `likely ${likelyText}, almost surely by ${surelyText}`;
  const open = review ? [] : o.waits.filter((w) => w.class !== 'done');
  const after = open.length ? ` Counted from when ${list(open.map((w) => (w.title ? `${keyedHtml(w.key, keys)} (${escapeHtml(w.title.replace(/[.\s]+$/, ''))})` : keyedHtml(w.key, keys))))} ${open.length > 1 ? 'finish' : 'finishes'}.` : '';
  const last = c.related.parts.find((x) => x.setsDate);
  const sets = last ? ` The last to finish is <a href="${escapeHtml(last.url)}" title="${escapeHtml(last.title)}">${escapeHtml(last.key)}</a> (${escapeHtml(last.title.replace(/[.\s]+$/, ''))}), so it sets the date.` : '';
  const basis = o.fromParts ? escapeHtml(named(o.basis)).replace(/(\d+ open parts?)/, '<a href="#parts">$1</a>') + sets : escapeHtml(named(o.basis));
  // A line nobody handed out runs nothing yet; the range counts as if it were handed out today (VAN-3182).
  const handed = o.notHandedOut ? ' Nobody has handed out its line yet, so this counts as if it starts today.' : '';
  const holds = o.holds ? ` ${escapeHtml(o.holds)}` : '';
  if (review) return { head: approves ? 'Done when you approve it' : 'Done when it is approved', sub: `if sent back, ${words}`, ...range, basis: { html: `${basis}${after}${handed}${holds}` }, review: true };
  return { head: o.p50 === o.p85 ? `Almost surely by ${surelyText}` : `Likely ${likelyText}`, ...(o.p50 === o.p85 ? {} : { sub: `almost surely by ${surelyText}` }), ...range, basis: { html: `${basis}${after}${handed}${holds}` }, review: false };
}
