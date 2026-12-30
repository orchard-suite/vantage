/**
 * The item sheet: tapping an item opens what the roadmap knows of it, its
 * question, parts, proof, dates, forecast, and what it waits on, beside
 * the roadmap on a wide screen and from the bottom on a phone. The item's
 * page is one link away, and so is each part's.
 */
import { dayIn, finishWords, proofWords, shortDay, type RoadmapData, type RoadmapItem } from '@vantage/layout/core';
import { h } from '../dom.ts';
import { plansWords } from './lanes.ts';

const SOURCE: Record<NonNullable<RoadmapItem['endedBy']>, string> = { proof: 'proof; proven', ticket: 'the tracker closed it', approved: 'a second person approved it', attested: 'a person said so; attested, not proof' };

/** What a person who writes the workspace may do to the item's place from its sheet. */
export interface SheetMoves {
  readonly up?: () => void;
  readonly down?: () => void;
}

function moveRow(moves: SheetMoves): HTMLElement {
  const row = h('div', 'rm-move');
  const add = (text: string, go: (() => void) | undefined): void => {
    const b = h('button', undefined, text);
    b.type = 'button';
    b.disabled = !go;
    if (go) b.addEventListener('click', go);
    row.appendChild(b);
  };
  add('Move up', moves.up);
  add('Move down', moves.down);
  return row;
}

export function fillSheet(sheet: HTMLElement, i: RoadmapItem, data: RoadmapData, close: () => void, moves?: SheetMoves): void {
  sheet.replaceChildren();
  const head = h('div', 'rm-sheet-head');
  const shut = h('button', undefined, 'Close');
  shut.type = 'button';
  shut.addEventListener('click', close);
  head.append(h('span', 'rm-key', i.key), h('span', `rm-pill rm-t-${i.class}`, i.stateText), shut);
  sheet.append(head, h('h2', undefined, i.title));
  if (i.note) sheet.appendChild(h('p', 'rm-note', i.note));
  const facts: [string, string][] = [['Proof', proofWords(i, data)]];
  if (i.run) facts.push(['Working', i.run]);
  if (i.owner) facts.push(['Owner', i.owner]);
  if (i.began) facts.push(['Began', shortDay(i.began)]);
  if (i.ended) facts.push(['Finished', `${dayIn(i.ended, data.today)}, by ${SOURCE[i.endedBy ?? 'proof']}${i.awaitsProof ? '; the proof it names has not certified it yet' : ''}`]);
  if (i.forecast && !i.ended) facts.push(['Forecast', `50% by ${shortDay(i.forecast.p50)}, 85% by ${shortDay(i.forecast.p85)}${i.forecast.held ? `; ${i.forecast.held}` : ''}`]);
  else if (!i.ended) facts.push(['Forecast', finishWords(i)]);
  if (i.planned?.start || i.planned?.end) facts.push(['Plan', [i.planned.start, i.planned.end].filter(Boolean).map((d) => shortDay(d!)).join(' to ')]);
  if (i.promised) facts.push(['Promised', shortDay(i.promised)]);
  if (i.due) facts.push(['Due', `${shortDay(i.due.date)}${i.due.overdue ? ', overdue' : i.due.soon ? ', soon' : ''}`]);
  if (i.plans?.length) facts.push(['Plans', plansWords(i.plans).slice(3)]);
  if (i.waitsOn.length) facts.push(['Waits on', i.waitsOn.join(', ')]);
  const m = data.milestone;
  if (m?.path.includes(i.key)) facts.push(['Path', `On the critical path to ${m.title}`]);
  else if (m && m.slack[i.key] !== undefined) facts.push(['Slack', `${m.slack[i.key]} days before ${m.title} moves`]);
  const dl = h('dl');
  for (const [k, v] of facts) dl.append(h('dt', undefined, k), h('dd', undefined, v));
  sheet.appendChild(dl);
  if (i.partList?.length) {
    sheet.appendChild(h('b', undefined, `Parts, ${i.parts.done} of ${i.parts.total} done`));
    const ul = h('ul');
    for (const p of i.partList) {
      const row = h(p.url ? 'a' : 'div');
      if (p.url) row.setAttribute('href', p.url);
      row.append(h('span', 'rm-key', p.key), h('span', undefined, p.title), h('span', `rm-pill rm-t-${p.class}`, p.stateText));
      const li = h('li');
      li.appendChild(row);
      ul.appendChild(li);
    }
    sheet.appendChild(ul);
  }
  if (moves) sheet.appendChild(moveRow(moves));
  if (i.url) {
    const a = h('a', 'rm-open', `Open ${i.key}`);
    a.href = i.url;
    sheet.appendChild(a);
  }
  // An item with parts has a level of its own (VAN-3051).
  if (i.url && i.parts.total) {
    const a = h('a', 'rm-open', 'Open its parts');
    a.href = `${i.url}/parts`;
    sheet.appendChild(a);
  }
  sheet.hidden = false;
  shut.focus();
}
