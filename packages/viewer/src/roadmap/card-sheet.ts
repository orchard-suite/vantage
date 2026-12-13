/**
 * The sheet a Schedule or Ranked card opens (VAN-3166): where the card
 * stands on the schedule, its rank, time, waits, and when it likely ends,
 * above what the roadmap knows of the item, its parts, its proof, and its
 * forecast. The schedule's facts show at once; the item's own come with
 * one read of it.
 */
import { minutesText, timeText, type RoadmapData, type ScheduleCard } from '@vantage/layout/core';
import { h } from '../dom.ts';
import { clock, liveWords, startsWords } from './schedule-card.ts';
import { fillSheet, type SheetMoves } from './sheet.ts';

/** When a card likely ends and ends at the latest, as clock times from when the schedule was read. */
export function endsWords(c: ScheduleCard, now: number): string {
  const at = (m: number): string => clock(new Date(now + m * 60_000).toISOString());
  return `Likely done ${at(c.end)}, late ${at(c.lateEnd)} (in ${minutesText(c.end)} to ${minutesText(c.lateEnd)})`;
}

/** What the schedule says of a card, as the sheet's first facts. */
export function scheduleFacts(c: ScheduleCard, lane: string | undefined, now: number): HTMLElement {
  const facts: [string, string][] = [['Rank', `#${c.rank} in its program's order`], ['Size', c.size ? `${c.size}, ${timeText(c.time)}` : timeText(c.time)], ['Starts', startsWords(c)], ['Ends', endsWords(c, now)]];
  if (lane) facts.push(['Lane', lane]);
  facts.push(['Waits on', c.waitsOn.length ? c.waitsOn.join(', ') : 'nothing'], ['Frees', String(c.frees)]);
  const live = liveWords(c, now);
  if (live) facts.push(['At work', [live.worked, live.quiet].filter(Boolean).join('. ')]);
  if (c.critical) facts.push(['Path', 'On the critical path']);
  const dl = h('dl', 'rm-sched');
  for (const [k, v] of facts) dl.append(h('dt', undefined, k), h('dd', undefined, v));
  return dl;
}

/** Fills the sheet from the card, with the link to its page; `data` adds what the roadmap knows of it, and `reading` says it is on its way. */
export function fillCardSheet(sheet: HTMLElement, c: ScheduleCard, lane: string | undefined, now: number, close: () => void, data: RoadmapData | undefined, reading: boolean, moves?: SheetMoves): void {
  const item = data?.items.find((i) => i.key === c.key);
  if (item && data) {
    fillSheet(sheet, item, data, close, moves);
    sheet.querySelector('h2')?.after(scheduleFacts(c, lane, now));
    return;
  }
  sheet.replaceChildren();
  const head = h('div', 'rm-sheet-head');
  const shut = h('button', undefined, 'Close');
  shut.type = 'button';
  shut.addEventListener('click', close);
  head.append(h('span', 'rm-key', c.key), h('span', `rm-pill rm-t-${c.class}`, c.stateText), shut);
  sheet.append(head, h('h2', undefined, c.title), scheduleFacts(c, lane, now));
  if (reading) sheet.appendChild(h('p', 'rm-none', 'Reading its parts and proof.'));
  if (c.url) {
    const a = h('a', 'rm-open', `Open ${c.key}`);
    a.href = c.url;
    sheet.appendChild(a);
  }
  sheet.hidden = false;
  shut.focus();
}
