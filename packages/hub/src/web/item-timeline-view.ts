/**
 * An item's timeline on its page (item-timeline.ts folds it): each entry
 * with its face, who, a tag for an agent or a tracker, its words, its
 * time, and the fields it changed, old to new; a segmented filter shows
 * one kind of writer at a time.
 */
import type { KeyLinks } from '@vantage/model';
import { whenText } from '../day.ts';
import { escapeHtml } from './html.ts';
import { ico } from './icons.ts';
import { agentFace, personFace, segmented } from './grammar.ts';
import { nameOf } from './people.ts';
import { named } from './marks.ts';
import { bodyHtml, keyedHtml } from './decisions-page.ts';
import { trackerMark } from './mirror-view.ts';
import type { TimelineBy, TimelineEntry } from './item-timeline.ts';

const WORD: Record<TimelineBy, string> = { person: 'People', agent: 'Agents', proof: 'Vantage', tracker: 'Tracker' };

/**
 * The timeline, newest first under the box that writes a note (VAN-5017).
 * An agent's run of lines with no words of its own (its claim, its start,
 * its moves, its stop) folds into one row with its steps behind it. `me` is
 * the reader's address: an agent acting for them says no "for".
 */
export function timelineHtml(entries: readonly TimelineEntry[], older: number, keys: KeyLinks, form: string, api: string, me?: string): string {
  const row = (e: TimelineEntry, i: number): string => {
    const face = e.by === 'agent' ? agentFace(e.who, false) : e.by === 'person' ? personFace(e.who) : e.by === 'tracker' ? trackerMark(e.tracker ?? e.who) : `<span class="tl-proof" aria-hidden="true">${ico('check', 12)}</span>`;
    const name = e.by === 'person' ? (me && e.who === me ? 'You' : nameOf(e.who)) : e.who;
    const changes = e.changes.length ? `<dl class="tl-ch">${e.changes.map((c) => `<dt>${escapeHtml(c.field)}</dt><dd>${changeHtml(c, keys)}</dd>`).join('')}</dl>` : '';
    const text = e.text ? `<div class="tl-text">${bodyHtml(`tl-${i}`, e.text, keys)}</div>` : '';
    const proof = e.proof?.length ? `<p class="tl-pf">${e.proof.map((x) => `<code>${escapeHtml(x)}</code>`).join(' ')}</p>` : '';
    const edited = e.note?.edited ? '<span class="tl-ed">edited</span>' : '';
    const forWhom = e.for && e.for !== me ? `<span class="tl-for">for ${escapeHtml(nameOf(e.for))}</span>` : '';
    return `<li data-by="${e.by}">${face}<div class="tl-b"><p class="tl-h"><b>${escapeHtml(name)}</b>${forWhom}${e.by === 'agent' || e.by === 'tracker' ? `<span class="tl-tag ${e.by}">${e.by}</span>` : ''}<span class="tl-what">${keyedHtml(e.what, keys)}</span>${edited}<time datetime="${escapeHtml(e.at)}">${escapeHtml(whenText(e.at))}</time></p>${changes}${text}${proof}${e.note?.may ? noteFix(api, e.note) : ''}</div></li>`;
  };
  const rows: string[] = [];
  const newest = entries.map((e, i) => ({ e, i })).reverse();
  for (let k = 0; k < newest.length; ) {
    const run = [newest[k]!];
    while (k + run.length < newest.length && quiet(newest[k + run.length]!.e) && quiet(run[0]!.e) && newest[k + run.length]!.e.who === run[0]!.e.who) run.push(newest[k + run.length]!);
    k += run.length;
    if (run.length < 2) {
      rows.push(row(run[0]!.e, run[0]!.i));
      continue;
    }
    const first = run[run.length - 1]!.e;
    const last = run[0]!.e;
    const span = whenText(first.at) === whenText(last.at) ? whenText(last.at) : `${whenText(first.at)} to ${whenText(last.at)}`;
    rows.push(`<li data-by="agent" class="tl-fold">${agentFace(last.who, false)}<div class="tl-b"><details><summary class="tl-h"><b>${escapeHtml(last.who)}</b><span class="tl-tag agent">agent</span><span class="tl-what">${escapeHtml(`${run.length} steps`)}</span><time datetime="${escapeHtml(last.at)}">${escapeHtml(span)}</time></summary><ol class="tl-steps">${[...run].reverse().map(({ e }) => `<li><span>${keyedHtml(e.what, keys)}</span>${e.changes.length ? `<small>${e.changes.map((c) => `${escapeHtml(c.field)}: ${changeHtml(c, keys)}`).join(' · ')}</small>` : ''}</li>`).join('')}</ol></details></div></li>`);
  }
  const kinds = (['person', 'agent', 'proof', 'tracker'] as const).filter((b) => entries.some((e) => e.by === b));
  const filter = kinds.length > 1 ? segmented('Show', [{ label: 'All', value: 'all', pressed: true }, ...kinds.map((b) => ({ label: WORD[b], value: b }))], 'timeline') : '';
  const left = older > 0 ? `<p class="tl-older">${older} older event${older === 1 ? ' is' : 's are'} hidden.</p>` : '';
  return `<section class="tl" aria-labelledby="tl-h"><div class="tl-head"><h2 id="tl-h">Activity<span class="ct">${entries.length}</span></h2>${filter}</div>${form}<ol class="tl-list" data-live="history">${rows.join('')}</ol>${left}</section>`;
}

/** An agent's line with no words and no proof of its own: bookkeeping that folds with its neighbors. */
const quiet = (e: TimelineEntry): boolean => e.by === 'agent' && !e.text && !e.proof?.length && !e.note;

/** Edit or retract a note the reader may change (VAN-3006): its words in place, or a reason it goes. */
function noteFix(api: string, n: NonNullable<TimelineEntry['note']>): string {
  const at = `${api}/notes/${n.id}`;
  return `<details class="tl-fix"><summary>Edit or retract</summary><form class="work-note work-note-edit" data-api="${escapeHtml(at)}"><label class="sr-only" for="ne-${n.id}">Note</label><textarea class="field" id="ne-${n.id}" name="text" rows="3" maxlength="4000" required>${escapeHtml(n.text)}</textarea><button class="btn sm">Save</button></form><form class="work-note work-note-retract" data-api="${escapeHtml(at)}/retract"><label class="sr-only" for="nr-${n.id}">Why it goes</label><input class="field" id="nr-${n.id}" name="reason" maxlength="4000" placeholder="Why it goes (optional)"><button class="btn sm">Retract</button></form></details>`;
}

/** A day with no time of day, as a tracker writes a date field: the day alone. */
const dayOnly = (v: string): string => v.replace(/^(\d{4}-\d{2}-\d{2})[ T]00:00:00(?:\.0+)?$/, '$1');

/** One field's change, old to new; a change whose values are too long to keep says only that it changed. */
function changeHtml(c: TimelineEntry['changes'][number], keys: KeyLinks): string {
  if (c.from === undefined && c.to === undefined) return '<span>changed</span>';
  return `<s>${escapeHtml(c.from !== undefined ? named(dayOnly(c.from)) : 'not set')}</s>${ico('right', 12)}<span>${c.to !== undefined ? keyedHtml(named(dayOnly(c.to)), keys) : 'not set'}</span>`;
}

/** Shows the entries the filter picks. */
export const TIMELINE_SCRIPT = `document.addEventListener('vt-pick',function(e){var s=e.target.closest('[data-name=timeline]');if(!s)return;s.querySelectorAll('button').forEach(function(b){b.setAttribute('aria-pressed',String(b.getAttribute('data-value')===e.detail.value))});document.querySelectorAll('.tl-list>li').forEach(function(li){li.hidden=e.detail.value!=='all'&&li.getAttribute('data-by')!==e.detail.value})});`;
