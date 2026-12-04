/**
 * Why a row sits where it does on the Desk, drawn on its stage (VAN-5024):
 * three numbers (how many items acting on it frees, the most urgent of
 * them, and days to the nearest milestone), then the chain from the
 * reader's act through what it frees to that milestone. A row that frees
 * nothing and reaches no milestone draws none of it.
 */
import type { DeskRow } from '../desk/queue.ts';
import { calendarDay, dayOf } from '../day.ts';
import { escapeHtml } from './html.ts';
import { keyChip } from './grammar.ts';

/** Days from today to a day, as a row says it: 8d, today, 2d late. */
export function daysTo(date: string, now: number): { readonly n: number; readonly text: string } {
  const n = Math.round((Date.parse(date) - Date.parse(dayOf(now))) / 86_400_000);
  return { n, text: n < 0 ? `${-n}d late` : n === 0 ? 'today' : `${n}d` };
}

const cap = (w: string): string => w.charAt(0).toUpperCase() + w.slice(1);

/** The stats and the chain, or nothing when acting on the row frees nothing. */
export function whyHtml(r: DeskRow, now: number): string {
  const w = r.weight;
  if (!w.frees && !w.milestone) return '';
  const stat = (big: string, unit: string, line: string): string => `<div class="sg-stat"><b>${escapeHtml(big)}${unit ? `<em>${escapeHtml(unit)}</em>` : ''}</b><span>${escapeHtml(line)}</span></div>`;
  const due = w.milestone ? daysTo(w.milestone.date, now) : null;
  const act = r.form === 'question' || r.form === 'mention' ? 'you answer' : 'you act';
  const stats = [
    stat(String(w.frees), w.frees === 1 ? 'item' : 'items', `free up when ${act}`),
    ...(w.urgency ? [stat(cap(w.urgency), '', 'the most urgent of them')] : []),
    ...(w.milestone && due ? [stat(due.n < 0 ? String(-due.n) : String(due.n), due.n < 0 ? (due.n === -1 ? 'day late' : 'days late') : due.n === 1 ? 'day' : 'days', `to ${w.milestone.title}, ${calendarDay(w.milestone.date, dayOf(now))}`)] : []),
  ];
  const step = (cls: string, what: string, meta: string): string => `<li class="${cls}"><i aria-hidden="true"></i><span class="sg-cx">${what}</span>${meta ? `<span class="sg-cm">${escapeHtml(meta)}</span>` : ''}</li>`;
  const freed = w.freed.map((f) => step(f.depth > 1 ? 'in' : '', `${keyChip(f.key, f.url)}<span>${escapeHtml(f.title)}</span>`, f.urgency ? cap(f.urgency) : ''));
  const more = w.frees > w.freed.length ? [step('in', `<span>${escapeHtml(`and ${w.frees - w.freed.length} more`)}</span>`, '')] : [];
  const ms = w.milestone && due ? [step('ms', `${keyChip(w.milestone.key, w.milestone.url)}<span>${escapeHtml(w.milestone.title)}</span>`, `${calendarDay(w.milestone.date, dayOf(now))}, ${due.text === 'today' ? 'today' : due.n < 0 ? due.text : `in ${due.text}`}`)] : [];
  const chain = [step('you', `<span>${escapeHtml(cap(act))}</span>`, 'now'), step('self', `${keyChip(r.key, r.keyHref)}<span>${escapeHtml(r.title)}</span>`, ''), ...freed, ...more, ...ms].join('');
  return `<section class="sg-moves" aria-label="Why it is here"><h3 class="sg-h">Why it is here</h3><div class="sg-stats" style="--n:${stats.length}">${stats.join('')}</div><h3 class="sg-h">What it frees</h3><ol class="sg-chain">${chain}</ol></section>`;
}
