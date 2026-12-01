/**
 * One conflict between records, compared (VAN-3072): the clashing
 * passages side by side, each in its record, then the agent's pick with
 * how sure it is, the evidence, the case against, and the ways to settle.
 * A person who rules every record settles it here in one act; everyone
 * else reads who it waits on. An agent reads the same conflict as text at
 * `conflicts/<n>`.
 */
import type { KeyLinks } from '@vantage/model';
import type { ConflictRow } from '../standards/repo.ts';
import type { PlacedRow } from '../decisions/repo.ts';
import { refOf } from '../decisions/repo.ts';
import { recordUrl } from '../decisions/read.ts';
import { dayOf } from '../day.ts';
import { escapeHtml } from './html.ts';
import { ico } from './icons.ts';
import { bodyHtml, statusPill } from './decisions-page.ts';

export interface ConflictView {
  readonly c: ConflictRow;
  /** Its records in its order, each with the workspace that holds it. */
  readonly records: readonly { readonly row: PlacedRow; readonly workspace: string }[];
  /** The blended record a blend pick names, when it does. */
  readonly by?: { readonly row: PlacedRow; readonly workspace: string };
  readonly rulers: readonly string[];
  /** Whether the reader settles it. */
  readonly rules: boolean;
  readonly links: KeyLinks;
}

const WAY_WORDS = { amend: 'Keep one, amend the other', blend: 'A blended record supersedes both', none: 'Not a conflict' } as const;
const SURE_WORDS = { sure: 'Sure', leaning: 'Leaning', split: 'Split' } as const;

const recordLink = (r: { row: PlacedRow; workspace: string }): string => `<a href="${escapeHtml(recordUrl(r.workspace, refOf(r.row)))}">${escapeHtml(refOf(r.row))}</a>`;

/** One side: its record, what it says that clashes, and what it decides whole, folded. */
function side(v: ConflictView, r: { row: PlacedRow; workspace: string }): string {
  const quotes = (v.c.passages ?? []).filter((p) => p.record === r.row.id).map((p) => `<blockquote class="cf-quote">${escapeHtml(p.quote)}</blockquote>`);
  const role = v.c.pick?.way === 'amend' ? (v.c.pick.keep === r.row.id ? '<span class="cf-role">stands</span>' : v.c.pick.amend === r.row.id ? '<span class="cf-role cf-changes">changes</span>' : '') : '';
  return `<section class="cf-side" aria-label="${escapeHtml(refOf(r.row))}"><header><span class="ref">${recordLink(r)}</span>${statusPill(r.row.status)}${role}</header><h3>${escapeHtml(r.row.title)}</h3><p class="cf-day">Decided ${escapeHtml(r.row.decided_on ?? 'on no recorded day')}</p>${quotes.join('')}<details class="cf-whole"><summary>What ${escapeHtml(refOf(r.row))} decides</summary>${bodyHtml(`${r.row.id}-cf`, r.row.decision, v.links)}</details></section>`;
}

/** The pick: the way, how sure, why, and for an amendment its words before and after. */
function pickHtml(v: ConflictView): string {
  const pick = v.c.pick;
  if (!pick) return '';
  const byRef = (id: string | undefined): string => {
    const r = v.records.find((x) => x.row.id === id);
    return r ? recordLink(r) : '';
  };
  const what =
    pick.way === 'amend'
      ? `<p>Keep ${byRef(pick.keep)}. Amend ${byRef(pick.amend)}, which then names ${byRef(pick.keep)} as related:</p><div class="cf-diff"><del>${escapeHtml(pick.old ?? '')}</del><ins>${escapeHtml(pick.new ?? '')}</ins></div>`
      : pick.way === 'blend'
        ? `<p>Accept ${v.by ? recordLink(v.by) : 'the blended record'}, and mark ${v.records.map(recordLink).join(' and ')} superseded by it.</p>`
        : '<p>Rule it not a conflict. The pair is never raised again.</p>';
  return `<section class="cf-pick" aria-labelledby="cf-pick"><h2 id="cf-pick">The pick: ${escapeHtml(WAY_WORDS[pick.way])} <span class="cf-role">${escapeHtml(SURE_WORDS[pick.confidence])}</span></h2>${what}${bodyHtml(`cf-${v.c.number}-pick`, pick.reason, v.links)}</section>`;
}

/** The ways to settle, for a person who rules every record; who it waits on, for anyone else. */
function settleHtml(v: ConflictView): string {
  const c = v.c;
  if (c.state === 'settled') return `<div class="banner">${ico('check', 16)}<span>${escapeHtml(`Settled by ${c.ruling ?? 'its pick'} on ${c.ruled_at ? dayOf(c.ruled_at) : 'a day not recorded'}${c.ruled_by ? `, by ${c.ruled_by}` : ''}${c.note ? `: ${c.note}` : '.'}`)}</span></div>`;
  if (c.state === 'dismissed') return `<div class="banner"><span>${escapeHtml(`Ruled not a conflict on ${c.ruled_at ? dayOf(c.ruled_at) : 'a day not recorded'}${c.ruled_by ? ` by ${c.ruled_by}` : ''}: ${c.note ?? ''}. It is never raised again.`)}</span></div>`;
  const declined = c.ruling === 'declined' ? `<p class="cf-declined">${escapeHtml(`The last pick was declined: ${c.note ?? ''}. It waits for an agent to patch a better one.`)}</p>` : '';
  if (!v.rules) return `<div class="banner"><span>${escapeHtml(`It waits on the people who rule ${v.records.map((r) => refOf(r.row)).join(' and ')}: ${v.rulers.join(', ') || 'nobody on the hub'}.`)}</span></div>${declined}`;
  const api = escapeHtml(`/api/v1/conflicts/${c.number}/rule`);
  const accept = c.ruling === 'declined' ? '' : `<form class="cf-act" data-api="${api}" data-settle="accept"><button class="btn sm primary">Settle as picked</button><span>${escapeHtml(c.pick?.way === 'none' ? 'Closes it as not a conflict.' : c.pick?.way === 'blend' ? 'Accepts the blended record and supersedes every side.' : 'Amends the record that changes, in one act.')}</span></form>`;
  const none = `<form class="cf-act" data-api="${api}" data-settle="none"><input class="field" name="note" maxlength="500" placeholder="Why they do not clash" aria-label="Why they do not clash" required><button class="btn sm">Not a conflict</button></form>`;
  const decline = c.ruling === 'declined' ? '' : `<form class="cf-act" data-api="${api}" data-settle="decline"><input class="field" name="note" maxlength="500" placeholder="What is wrong with the pick" aria-label="What is wrong with the pick" required><button class="btn sm">Decline the pick</button></form>`;
  return `<section class="cf-settle work-actions" aria-labelledby="cf-settle"><h2 id="cf-settle">Settle it</h2>${declined}${accept}${none}${decline}<p class="cf-other">Another way, such as keeping the other side or a blended record, is a new pick: ask your agent to patch <code>conflicts/${c.number}</code>.</p><p class="work-error" role="alert" hidden></p></section>`;
}

export function conflictBody(v: ConflictView): string {
  const c = v.c;
  const names = v.records.map((r) => refOf(r.row)).join(' and ');
  const crumbs = `<nav class="crumbs" aria-label="Breadcrumb"><a href="/">Inbox</a>${ico('right', 12)}<span aria-current="page">conflicts/${c.number}</span></nav>`;
  const head = `<header class="dec-head">${crumbs}<span class="ref">conflicts/${c.number}</span><h1>${escapeHtml(`${names} clash`)}</h1><div class="ws-meta"><span class="cf-role">${escapeHtml(c.state)}</span><span>${escapeHtml(`Filed ${dayOf(c.filed_at)}${c.filed_by ? ` by ${c.filed_by}` : ''}`)}</span></div></header>`;
  const sides = `<div class="cf-sides">${v.records.map((r) => side(v, r)).join('')}</div>`;
  const body = `<article class="dec-body cf-body"><h2>Why they clash</h2>${bodyHtml(`cf-${c.number}-why`, c.why, v.links)}${pickHtml(v)}<h2>Evidence</h2>${bodyHtml(`cf-${c.number}-ev`, c.evidence ?? '', v.links)}<h2>The case against the pick</h2>${bodyHtml(`cf-${c.number}-ag`, c.against ?? '', v.links)}</article>`;
  return `<div class="dec-page cf-page">${head}${sides}${settleHtml(v)}${body}</div>`;
}

/** The settle controls' script: one listener, each form posts once until it fails. */
export const CONFLICT_SCRIPT = `
(() => {
  const csrf = document.querySelector('meta[name=csrf]')?.content ?? '';
  const keys = new WeakMap();
  document.addEventListener('submit', async (e) => {
    const f = e.target.closest('form[data-settle]');
    if (!f) return;
    e.preventDefault();
    if (!keys.has(f)) keys.set(f, crypto.randomUUID());
    const err = f.closest('.cf-settle')?.querySelector('.work-error');
    const note = f.querySelector('[name=note]')?.value;
    const body = f.dataset.settle === 'accept' ? { accept: true } : { [f.dataset.settle]: note };
    const res = await fetch(f.dataset.api, { method: 'POST', headers: { 'content-type': 'application/json', 'x-csrf-token': csrf, 'idempotency-key': keys.get(f) }, body: JSON.stringify(body) });
    if (res.ok) return location.reload();
    keys.delete(f);
    const j = await res.json().catch(() => ({}));
    if (err) { err.textContent = j.message || j.error || 'That did not land; try again.'; err.hidden = false; }
  });
})();
`;
