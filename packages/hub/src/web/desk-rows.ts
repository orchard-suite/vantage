/**
 * The Desk's queue drawn (VAN-5017, VAN-5024): the count and the mix of
 * what waits, the lanes in the order that unblocks the most, and one row
 * per thing. A row says what it is by its mark and one colored word (an
 * agent that stopped never reads as at work), who asked and what, and why
 * it sits where it does: what acting on it frees, how urgent that is, and
 * the milestone it reaches. Review folds the rows nothing waits on.
 */
import type { Asker, Desk, DeskRow, Lane } from '../desk/queue.ts';
import { ageOf, LANES, LANE_WORD } from '../desk/queue.ts';
import { urgencyOf, type Weight } from '../desk/weight.ts';
import { escapeHtml } from './html.ts';
import { ico } from './icons.ts';
import { keyChip } from './grammar.ts';
import { agentFace, personFace, systemFace } from './grammar.ts';
import { named } from './marks.ts';
import { daysTo } from './desk-why.ts';

/** An asker's face and name. */
export function askerLine(a: Asker, size: 'sm' | 'md' = 'sm'): string {
  switch (a.kind) {
    case 'agent':
      return `${agentFace(a.name, a.live, size)}<b>${escapeHtml(a.name)}</b>`;
    case 'person':
      return `${personFace(a.name, size)}<b>${escapeHtml(named(a.name))}</b>`;
    case 'system':
      return `${systemFace(a.name, size)}<b>${escapeHtml(a.name)}</b>`;
    case 'hub':
      return `${systemFace('Vantage', size)}<b>Vantage</b>`;
  }
}

export type DeskTab = Lane | 'all' | 'mentioned';

/** The Desk's address with a tab and a row open. */
export function deskHref(tab: DeskTab, open?: string): string {
  const p = new URLSearchParams();
  if (tab !== 'all') p.set('tab', tab);
  if (open) p.set('open', open);
  const q = p.toString();
  return q ? `/?${q}` : '/';
}

/** The marks a row draws, one per state, none of them moving. */
const GLYPHS = {
  approve: '<circle cx="8" cy="8" r="6.25" class="gs"/><path d="M8 4.8V8l2.2 1.4" class="gs"/>',
  waiting: '<circle cx="8" cy="8" r="6.25" class="gs"/><circle cx="8" cy="8" r="2.6" class="gf"/>',
  stopped: '<circle cx="8" cy="8" r="7" class="gf"/><rect x="5.6" y="5" width="1.6" height="6" rx=".5" class="gk"/><rect x="8.8" y="5" width="1.6" height="6" rx=".5" class="gk"/>',
  decide: '<rect x="3.3" y="3.3" width="9.4" height="9.4" rx="1.6" transform="rotate(45 8 8)" class="gs"/><path d="M8 5.6v4.8" class="gs"/>',
  review: '<circle cx="8" cy="8" r="6.25" class="gs gd"/><path d="M5.4 8.2l1.8 1.8 3.4-3.6" class="gs"/>',
  freed: '<circle cx="8" cy="8" r="6.25" class="gs"/><path d="M6.6 5.4l3.2 2.6-3.2 2.6z" class="gf"/>',
  noticed: '<circle cx="8" cy="8" r="6.25" class="gs"/><path d="M8 4.8v3.8" class="gs"/><circle cx="8" cy="11" r=".9" class="gf"/>',
  mention: '<circle cx="8" cy="8" r="2.4" class="gs"/><path d="M10.4 8v.9a1.7 1.7 0 0 0 3.4 0V8a5.8 5.8 0 1 0-2.3 4.6" class="gs"/>',
} as const;
type Glyph = keyof typeof GLYPHS;
export type Tone = 'amber' | 'red' | 'vio' | 'blue' | 'green' | 'slate';

export function glyph(g: Glyph, tone: Tone, size = 16): string {
  return `<svg class="dq-g t-${tone}" width="${size}" height="${size}" viewBox="0 0 16 16" aria-hidden="true">${GLYPHS[g]}</svg>`;
}

/** A row's mark, its tone, and its one word. */
export function lookOf(r: DeskRow): { readonly glyph: Glyph; readonly tone: Tone; readonly word: string } {
  switch (r.form) {
    case 'approval':
      return { glyph: 'approve', tone: 'amber', word: 'Approve' };
    case 'gate':
      return { glyph: 'approve', tone: 'amber', word: r.what === 'connector' ? 'Connector waits' : 'Publication waits' };
    case 'proposal':
      return { glyph: 'approve', tone: 'amber', word: 'Plan change' };
    case 'move':
      return { glyph: 'approve', tone: 'amber', word: 'Your move' };
    case 'question':
      return r.agent === 'stopped' ? { glyph: 'stopped', tone: 'red', word: 'Stopped' } : { glyph: 'waiting', tone: 'vio', word: 'Needs your answer' };
    case 'mention':
      return { glyph: 'mention', tone: 'vio', word: 'Asks you' };
    case 'record':
      return { glyph: 'decide', tone: 'blue', word: r.what === 'revision' ? 'Revision' : r.what === 'move' ? 'Record move' : 'Proposed record' };
    case 'conflict':
      return { glyph: 'decide', tone: 'blue', word: 'Conflict' };
    case 'unreported':
      return { glyph: 'review', tone: 'green', word: 'Shipped, not marked done' };
    case 'unproven':
      return { glyph: 'review', tone: 'green', word: 'Done, not proven' };
    case 'freed':
      return { glyph: 'freed', tone: 'green', word: 'Free to start' };
    case 'stopped':
      return { glyph: 'stopped', tone: 'red', word: 'Stopped' };
    case 'due':
      return { glyph: 'approve', tone: r.what === 'overdue' ? 'red' : 'amber', word: r.what === 'overdue' ? 'Overdue' : 'Due soon' };
    case 'insight':
      return { glyph: 'noticed', tone: 'slate', word: 'Noticed' };
    case 'stale':
      return { glyph: 'noticed', tone: 'slate', word: r.what === 'old link' ? 'Old link' : r.what };
  }
}

const cap = (w: string): string => w.charAt(0).toUpperCase() + w.slice(1);

/** Why a row sits where it does, as small tokens; empty when nothing waits on it. */
export function whyTokens(w: Weight, now: number): string {
  const t: string[] = [];
  if (w.frees) t.push(`<span class="dq-tok"><i class="tk-frees"></i>Frees ${w.frees}</span>`);
  if (w.urgency && (w.frees || w.milestone || urgencyOf(w.urgency) === 3)) t.push(`<span class="dq-tok"><i class="tk-u${urgencyOf(w.urgency)}"></i>${escapeHtml(cap(w.urgency))}</span>`);
  if (w.milestone) t.push(`<span class="dq-tok ms">${escapeHtml(`${w.milestone.title} · ${daysTo(w.milestone.date, now).text}`)}</span>`);
  return t.length ? `<span class="dq-why">${t.join('')}</span>` : '';
}

/** What follows a row's word: the space, or what it waits on when that says more. */
function detailOf(r: DeskRow): string {
  switch (r.form) {
    case 'approval':
    case 'move':
    case 'mention':
    case 'stopped':
    case 'due':
      return r.where;
    default:
      return r.space ?? r.where;
  }
}

/** One row: its mark, what it asks, how long it waited, its key and state, who asked, and why it sits here. */
export function deskRow(r: DeskRow, tab: DeskTab, open: string | undefined, now: number): string {
  const look = lookOf(r);
  const key = r.form === 'approval' ? `<span class="dq-src">${escapeHtml(r.key)}</span>` : r.also ? `${keyChip(r.key, r.keyHref)}<span class="dq-and">and</span>${keyChip(r.also.key, r.also.href)}` : keyChip(r.key, r.keyHref);
  const detail = detailOf(r);
  const ask = r.form === 'question' && r.asks ? `<span class="dq-ask">${askerLine(r.who)}<span class="dq-q">${escapeHtml(r.asks)}</span></span>` : '';
  const cur = r.id === open ? ' aria-current="true"' : '';
  return `<li class="dq-row" data-row="${escapeHtml(r.id)}" data-lane="${r.lane}"${cur}>${glyph(look.glyph, look.tone)}<a class="dq-open" href="${escapeHtml(deskHref(tab, r.id))}" data-stage="/desk/stage?row=${encodeURIComponent(r.id)}">${escapeHtml(r.title)}</a><time datetime="${escapeHtml(r.at)}">${escapeHtml(ageOf(r.at, now))}</time><span class="dq-sub">${key}<span class="dq-st t-${look.tone}">${escapeHtml(look.word)}</span>${detail ? `<span class="dq-d">${escapeHtml(detail)}</span>` : ''}</span>${ask}${whyTokens(r.weight, now)}</li>`;
}

/** What each lane's heading says of its order. */
const HINT: Record<Lane, string> = { approve: 'Work stops until you act', answer: 'By what your answer frees', decide: 'By what waits on it', check: 'By what it frees' };

/** Review shows at least this many rows before it folds the rest. */
export const FOLD_MIN = 3;

/** Where a lane folds: after its last row that frees something or reaches a milestone, and never before FOLD_MIN. */
export function foldAt(rows: readonly DeskRow[], lane: Lane): number {
  if (lane !== 'check') return rows.length;
  let last = 0;
  rows.forEach((r, n) => {
    if (r.weight.frees || r.weight.milestone) last = n + 1;
  });
  return Math.min(rows.length, Math.max(FOLD_MIN, last));
}

/** One lane: its heading with its count and order, its rows, and its tail folded. */
export function laneHtml(lane: Lane, rows: readonly DeskRow[], tab: DeskTab, open: string | undefined, now: number): string {
  if (!rows.length) return '';
  const at = foldAt(rows, lane);
  const shown = rows.slice(0, at).map((r) => deskRow(r, tab, open, now)).join('');
  const rest = rows.slice(at);
  const fold = rest.length ? `<details class="dq-fold"${rest.some((r) => r.id === open) ? ' open' : ''}><summary>${ico('right', 12)}<span>${rest.length} more that nothing waits on</span></summary><ol class="dq-list">${rest.map((r) => deskRow(r, tab, open, now)).join('')}</ol></details>` : '';
  return `<section class="dq-grp" aria-label="${LANE_WORD[lane]}"><h2 class="dq-gh"><span class="dq-gn">${LANE_WORD[lane]}</span><span class="dq-gc" data-count="${lane}">${rows.length}</span><span class="dq-gs">${HINT[lane]}</span></h2><ol class="dq-list">${shown}</ol>${fold}</section>`;
}

/** The head: how many wait, the mix of what they are, and the lanes as filters. */
export function deskHead(d: Desk, tab: DeskTab): string {
  const n = d.counts.all;
  const title = n ? `<b data-count="all">${n}</b><span>${n === 1 ? 'waits on you' : 'wait on you'}</span>` : 'Nothing waits on you';
  const mix = n ? `<div class="dq-mix" aria-hidden="true">${LANES.filter((l) => d.counts[l]).map((l) => `<i class="mx-${l}" style="flex-grow:${d.counts[l]}"></i>`).join('')}</div>` : '';
  const pressed = (t: DeskTab): string => (tab === t || (t === 'all' && tab === 'mentioned') ? ' aria-current="page"' : '');
  const tabs = `<nav class="dq-tabs" aria-label="What waits on you"><a href="/"${pressed('all')}>All</a>${LANES.map((l) => `<a class="tb-${l}" href="${deskHref(l)}"${pressed(l)}><i></i><b data-count="${l}">${d.counts[l]}</b>${LANE_WORD[l].toLowerCase()}</a>`).join('')}</nav>`;
  return `<header class="dq-head"><p class="dq-eye">Desk</p><h1>${title}</h1>${mix}${tabs}</header>`;
}
