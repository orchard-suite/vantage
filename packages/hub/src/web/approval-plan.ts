/**
 * What an approval's run plans to change: a sentence that counts it, a bar
 * of how it splits, and a group a kind of change, riskiest first. Each group
 * counts its things by type and lists its first ones, so a plan of hundreds
 * of removals still shows what it changes and adds. Each act is a sign and a
 * word, never its colour alone.
 */
import { PLANNED_ACTS, type Planned, type PlannedAct, type PlannedItem } from '../catalog/reason-parts.ts';
import { escapeHtml } from './html.ts';
import { ico } from './icons.ts';

/** How many things a group lists before the rest fold. */
const FIRST = 10;

const ACT: Record<PlannedAct, { readonly sign: string; readonly word: string; readonly verb: string; readonly tone: string }> = {
  remove: { sign: '−', word: 'remove', verb: 'removes', tone: 'gone' },
  replace: { sign: '±', word: 'replace', verb: 'replaces', tone: 'move' },
  change: { sign: '~', word: 'change', verb: 'changes', tone: 'edit' },
  add: { sign: '+', word: 'add', verb: 'adds', tone: 'add' },
  import: { sign: '⇣', word: 'take in', verb: 'takes in', tone: 'in' },
};

const HOW = { added: 'added', removed: 'removed', changed: 'changed', later: 'known after it runs', replaces: 'forces replacement' } as const;

/** How many things each act touches, riskiest first, leaving out what touches none. */
export function plannedCounts(p: Planned): [PlannedAct, number][] {
  return PLANNED_ACTS.map((act): [PlannedAct, number] => [act, p.items.filter((i) => i.act === act).length]).filter(([, n]) => n > 0);
}

const num = (n: number): string => n.toLocaleString('en-US');

function sentence(counts: readonly [PlannedAct, number][]): string {
  const said = counts.map(([act, n], i) => `${i === 0 ? ACT[act].verb[0]!.toUpperCase() + ACT[act].verb.slice(1) : ACT[act].verb} <b class="ap-t-${ACT[act].tone}">${num(n)}</b>`);
  const joined = said.length === 1 ? said[0]! : `${said.slice(0, -1).join(', ')}${said.length > 2 ? ',' : ''} and ${said.at(-1)!}`;
  return `<p class="ap-say">${joined}.</p>`;
}

function row(item: PlannedItem): string {
  const parts = item.parts?.length
    ? `<ul class="ap-parts" aria-label="Parts that move">${item.parts.map((p) => `<li${p.how === 'replaces' ? ' class="gone"' : ''}>${escapeHtml(p.name)}${p.how ? ` <small>${HOW[p.how]}</small>` : ''}</li>`).join('')}</ul>`
    : '';
  return `<li class="ap-thing"><b>${escapeHtml(item.name)}</b>${item.kind ? `<small>${escapeHtml(item.kind)}</small>` : ''}${parts}</li>`;
}

/** The types a group touches, most first, when it touches more than one thing. */
function kinds(items: readonly PlannedItem[]): string {
  if (items.length < 2) return '';
  const by = new Map<string, number>();
  for (const i of items) if (i.kind) by.set(i.kind, (by.get(i.kind) ?? 0) + 1);
  const most = [...by].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  return most.length ? `<p class="ap-kinds">${most.map(([k, n]) => `<span>${escapeHtml(k)} <b>${num(n)}</b></span>`).join('')}</p>` : '';
}

function group(act: PlannedAct, items: readonly PlannedItem[]): string {
  const a = ACT[act];
  const list = (some: readonly PlannedItem[]): string => `<ul class="ap-things">${some.map(row).join('')}</ul>`;
  const rest = items.length > FIRST ? `<details class="ap-fold"><summary>${ico('right', 12)}<span>${escapeHtml(`Show the other ${num(items.length - FIRST)}`)}</span></summary>${list(items.slice(FIRST))}</details>` : '';
  return `<section class="ap-group" aria-label="${a.verb[0]!.toUpperCase()}${a.verb.slice(1)} ${num(items.length)}"><h3><span class="ap-sign ${a.tone}">${a.sign} ${a.word}</span><b>${num(items.length)}</b></h3>${kinds(items)}${list(items.slice(0, FIRST))}${rest}</section>`;
}

/** The plan whole: the sentence, the bar, and a group a kind of change, riskiest first. */
export function plannedHtml(p: Planned): string {
  const counts = plannedCounts(p);
  if (!counts.length) return '<p class="ap-say">It changes nothing.</p>';
  const bar = `<div class="ap-bar" aria-hidden="true">${counts.map(([act, n]) => `<span class="${ACT[act].tone}" style="flex-grow:${n}"></span>`).join('')}</div>`;
  const groups = counts.map(([act]) => group(act, p.items.filter((i) => i.act === act))).join('');
  return `<section class="ap-planned" aria-label="What it plans to change">${sentence(counts)}${bar}${groups}</section>`;
}
