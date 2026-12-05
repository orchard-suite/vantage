/**
 * One conflict between records, as a ruling to read (VAN-3072): a headline
 * that says the suggested fix, the records with the change shown in place,
 * then why they clash, what the fix keeps, the evidence, and the case
 * against. The ruling sits docked at the foot of the screen: a person who
 * rules every record settles it there in one act; everyone else reads who
 * it waits on. An agent reads the same conflict as text at `conflicts/<n>`.
 */
import type { ConflictRow } from '../standards/repo.ts';
import { refOf } from '../decisions/repo.ts';
import { dayOf } from '../day.ts';
import { escapeHtml } from './html.ts';
import { ico } from './icons.ts';
import { personLine } from './grammar.ts';
import { bodyHtml } from './decisions-page.ts';
import { fixCards, fixHeadline, sureMeter, type FixView } from './conflict-fix.ts';

export interface ConflictView extends FixView {
  readonly rulers: readonly string[];
  /** Whether the reader settles it. */
  readonly rules: boolean;
}

const STATE_WORDS: Record<ConflictRow['state'], string> = { open: 'Open', ruled: 'Settled', settled: 'Settled', dismissed: 'Not a conflict' };
const SETTLED_WORDS: Record<string, string> = { amend: 'one record was changed to agree', blend: 'the records were merged into one', none: 'ruled not a conflict' };

const people = (raw: readonly string[]): string => raw.map((x) => personLine(x)).join('');

/** What happened to a conflict that is closed, or to its last fix. */
function outcome(c: ConflictRow): string {
  const when = c.ruled_at ? dayOf(c.ruled_at) : 'a day not recorded';
  const by = c.ruled_by ? personLine(c.ruled_by) : '';
  const note = c.note ? `<q>${escapeHtml(c.note)}</q>` : '';
  if (c.state === 'dismissed') return `<div class="cf-outcome">${ico('check', 16)}<p><span>${escapeHtml(`Ruled not a conflict on ${when}${c.ruled_by ? ' by' : ''}`)}</span>${by}${note}<span>It will not come up again.</span></p></div>`;
  if (c.state !== 'open') return `<div class="cf-outcome">${ico('check', 16)}<p><span>${escapeHtml(`Settled on ${when}: ${SETTLED_WORDS[c.ruling ?? ''] ?? 'the suggested fix was used'}${c.ruled_by ? ' by' : ''}`)}</span>${by}${note}</p></div>`;
  if (c.ruling === 'declined') return `<div class="cf-outcome cf-declined">${ico('warn', 16)}<p><span>The fix below was declined:</span>${note}<span>An agent suggests a better one next.</span></p></div>`;
  return '';
}

/** The ruling, docked: the acts for a person who rules every record, or who it waits on for anyone else. */
function dock(v: ConflictView): string {
  const c = v.c;
  if (c.state !== 'open') return '';
  if (!v.rules) return `<div class="cf-dock"><p class="cf-waits"><span>${escapeHtml(`Only the people who approve ${v.records.map((r) => refOf(r.row)).join(' and ')} settle it:`)}</span>${v.rulers.length ? people(v.rulers) : '<span>nobody yet.</span>'}</p></div>`;
  const api = escapeHtml(`/api/v1/conflicts/${c.number}/rule`);
  const fresh = c.ruling !== 'declined' && c.pick;
  const none = c.pick?.way === 'none';
  const accept = fresh ? `<form data-api="${api}" data-settle="accept"><button class="btn primary">${none ? 'Close: not a conflict' : 'Use this fix'}</button></form>` : '';
  const open = (to: string, label: string): string => `<button type="button" class="btn" data-cf-open="${to}" aria-expanded="false" aria-controls="cf-${to}">${escapeHtml(label)}</button>`;
  const note = (to: string, ask: string, act: string): string => `<form class="cf-note" id="cf-${to}" data-api="${api}" data-settle="${to}" hidden><input class="field" name="note" maxlength="500" placeholder="${escapeHtml(ask)}" aria-label="${escapeHtml(ask)}" required><button class="btn primary">${escapeHtml(act)}</button></form>`;
  const acts = `${accept}${fresh ? open('decline', none ? 'They do clash' : 'Decline') : ''}${fresh && none ? '' : open('none', 'Not a conflict')}`;
  const notes = `${fresh ? note('decline', none ? 'Why they clash, for the next fix' : 'What is wrong with this fix?', 'Send') : ''}${fresh && none ? '' : note('none', 'Why do they not clash?', 'Send')}`;
  return `<div class="cf-dock" role="group" aria-label="Your ruling"><div class="cf-acts">${acts}${none ? '' : '<span class="cf-other">Want a different fix? Ask your agent.</span>'}</div>${notes}<p class="work-error" role="alert" hidden></p></div>`;
}

const section = (title: string, html: string, cls = ''): string => `<section class="cf-sec${cls}"><h2>${escapeHtml(title)}</h2>${html}</section>`;

export function conflictBody(v: ConflictView): string {
  const c = v.c;
  const eyebrow = `Conflict ${c.number}, ${STATE_WORDS[c.state].toLowerCase()}${c.state === 'open' && v.rules ? ', waits on you' : ''}`;
  const meta = `<div class="cf-meta">${c.pick ? sureMeter(c.pick.confidence) : ''}<span>Filed ${escapeHtml(dayOf(c.filed_at))}${c.filed_by ? ' by' : ''}</span>${c.filed_by ? personLine(c.filed_by) : ''}</div>`;
  const head = `<header class="cf-head"><p class="cf-eyebrow">${escapeHtml(eyebrow)}</p><h1 class="cf-lead">${fixHeadline(v)}</h1>${meta}${outcome(c)}</header>`;
  const fixTitle = c.pick?.way === 'none' || !c.pick ? 'What each says' : c.ruling === 'declined' ? 'The fix you declined' : 'The fix';
  const keeps = c.pick?.reason ? section(c.pick.way === 'none' ? 'Why it may not be a conflict' : 'What the fix keeps', bodyHtml(`cf-${c.number}-pick`, c.pick.reason, v.links)) : '';
  const rest = `${section(c.pick?.way === 'none' ? 'Why they seem to clash' : 'Why they clash', bodyHtml(`cf-${c.number}-why`, c.why, v.links))}${keeps}${c.evidence ? section('Evidence', bodyHtml(`cf-${c.number}-ev`, c.evidence, v.links)) : ''}${c.against ? section('The case against', bodyHtml(`cf-${c.number}-ag`, c.against, v.links), ' cf-against') : ''}`;
  return `<article class="cf-page">${head}${section(fixTitle, fixCards(v))}${rest}${dock(v)}</article>`;
}

/** The ruling's script: one listener opens a note, one posts each act once until it fails. */
export const CONFLICT_SCRIPT = `
(() => {
  const keys = new WeakMap();
  document.addEventListener('click', (e) => {
    const b = e.target.closest('[data-cf-open]');
    if (!b) return;
    const dock = b.closest('.cf-dock');
    const opening = b.getAttribute('aria-expanded') !== 'true';
    dock.querySelectorAll('[data-cf-open]').forEach((x) => x.setAttribute('aria-expanded', String(opening && x === b)));
    dock.querySelectorAll('.cf-note').forEach((f) => { f.hidden = !opening || f.id !== 'cf-' + b.dataset.cfOpen; });
    if (opening) dock.querySelector('#cf-' + b.dataset.cfOpen + ' input')?.focus();
  });
  document.addEventListener('submit', async (e) => {
    const f = e.target.closest('form[data-settle]');
    if (!f) return;
    e.preventDefault();
    if (!keys.has(f)) keys.set(f, crypto.randomUUID());
    const err = f.closest('.cf-dock')?.querySelector('.work-error');
    const note = f.querySelector('[name=note]')?.value;
    const body = f.dataset.settle === 'accept' ? { accept: true } : { [f.dataset.settle]: note };
    try {
      await vtSend('POST', f.dataset.api, body, { 'idempotency-key': keys.get(f) });
      location.reload();
    } catch (x) {
      keys.delete(f);
      if (err) { err.textContent = x.message; err.hidden = false; }
    }
  });
})();
`;
