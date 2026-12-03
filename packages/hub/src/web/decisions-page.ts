/**
 * What every page that draws decision records shares (records-page.ts,
 * record-view.ts, the Desk): Markdown bodies rendered with raw HTML shown
 * as text, where a citation or a key becomes a link to its thing
 * (VAN-0005), a status pill, and the controls that rule on a proposal.
 */
import { renderDoc } from '@vantage/render';
import { asideOf, splitKeys, type KeyLinks } from '@vantage/model';
import { escapeHtml } from './html.ts';
import { ico } from './icons.ts';
import { STATUS_LABEL, type Decision, type DecisionStatus } from '../decisions/types.ts';

const PILL: Record<DecisionStatus, string> = { proposed: 'warn', accepted: 'ok', declined: '', deprecated: '', superseded: '' };

export function statusPill(s: DecisionStatus): string {
  return `<span class="pill ${PILL[s]}">${STATUS_LABEL[s]}</span>`;
}

/** Markdown to HTML, with each citation and key a link to its thing, or plain text when it names nothing the reader may open. */
export function bodyHtml(id: string, markdown: string, links: KeyLinks): string {
  if (!markdown.trim()) return '<p class="none">None recorded.</p>';
  return renderDoc(id, markdown, undefined, undefined, links).html;
}

/** Plain words as HTML, with each key that resolves a link to its thing. */
export function keyedHtml(text: string, links: KeyLinks): string {
  const pieces = splitKeys(text);
  return pieces
    .map((p, i) => {
      if ('text' in p) return escapeHtml(p.text);
      const hit = links.get(p.key);
      const next = pieces[i + 1];
      return hit ? `<a class="key" href="${escapeHtml(hit.url)}"${hit.title ? ` title="${escapeHtml(`${p.key} ${hit.title}`)}"` : ''}>${escapeHtml(`${p.key}${asideOf(hit, next && 'text' in next ? next.text : '')}`)}</a>` : p.key;
    })
    .join('');
}

/** Every citation, item, and key a body's Markdown names, so the page resolves them before it draws. */
export function keysOf(...markdown: readonly string[]): string[] {
  const out = new Set<string>();
  for (const md of markdown) {
    const page = renderDoc('x', md);
    for (const k of [...page.decisions, ...page.items, ...page.keys, ...page.terms]) out.add(k);
  }
  return [...out];
}

/** The Markdown of a record's body, every part of it. */
export const recordMarkdown = (d: Decision): string[] => [d.context, d.decision, d.consequences, ...d.alternatives.map((a) => a.rejected)];

/** Who the reader rules as: a person the record waits on, or an admin acting for them (VAN-3073). */
export type RulingAs = boolean | 'admin';

/** Accept, and decline with a note: the one act of VAN-3069, wherever a record that waits on the reader shows. Decline opens its note only when asked for. */
export function rulingControls(ref: string, forOwner = false): string {
  const api = escapeHtml(`/api/v1/decisions/${encodeURIComponent(ref)}/rule`);
  const f = forOwner ? ' data-for="owner"' : '';
  return `<form class="dec-ruling" data-api="${api}" data-rule="accept"${f}><button class="btn sm primary" data-act="accept">${ico('check', 14)}Accept</button></form><details class="dec-decline"><summary class="btn sm" data-act="decline">Decline</summary><form class="dec-ruling" data-api="${api}" data-rule="decline"${f}><input class="field" name="note" maxlength="500" placeholder="Why it is declined" aria-label="Why ${escapeHtml(ref)} is declined" required><button class="btn sm">Decline it</button></form></details><p class="work-error" role="alert" hidden></p>`;
}

/** The controls under a row of a list, for a proposed record that waits on the reader. */
export function rowRuling(ref: string): string {
  return `<div class="work-actions dec-rule dec-row-rule" aria-label="Rule on ${escapeHtml(ref)}">${rulingControls(ref)}</div>`;
}

/** A ruling's script, on the record page and on every list with ruling rows: one listener on the page, so controls a peek loads later work too. Each control posts once until it fails, then shows the page as it stands, or the next card it names. A form with its own body (data-body) sends that, with its note under the name data-note gives. */
export const RULE_SCRIPT = `
(() => {
  const csrf = document.querySelector('meta[name=csrf]')?.content ?? '';
  const keys = new WeakMap();
  document.addEventListener('toggle', (e) => {
    const d = e.target;
    if (d instanceof HTMLDetailsElement && d.matches('.dec-decline') && d.open) d.querySelector('input')?.focus();
  }, true);
  document.addEventListener('submit', async (e) => {
    const f = e.target.closest('form[data-rule]');
    if (!f) return;
    e.preventDefault();
    if (!keys.has(f)) keys.set(f, crypto.randomUUID());
    const err = f.closest('.dec-rule')?.querySelector('.work-error');
    const note = f.querySelector('[name=note]')?.value;
    const body = f.dataset.body ? { ...JSON.parse(f.dataset.body), ...(f.dataset.note ? { [f.dataset.note]: note ?? '' } : {}) } : { ...(f.dataset.rule === 'accept' ? { accept: true } : { decline: note }), ...(f.dataset.for === 'owner' ? { forOwner: true } : {}) };
    const res = await fetch(f.dataset.api, { method: 'POST', headers: { 'content-type': 'application/json', 'x-csrf-token': csrf, 'idempotency-key': keys.get(f) }, body: JSON.stringify(body) });
    const next = f.dataset.next;
    if (res.ok) return next ? location.assign(next) : location.reload();
    keys.delete(f);
    const j = await res.json().catch(() => ({}));
    if (err) { err.textContent = j.details?.say || j.message || j.error || 'That did not land; try again.'; err.hidden = false; }
  });
})();
`;

/** What a proposal waits for, in words: its rulers, how many must accept, and how many have (VAN-2016). */
export function waitingWords(d: Pick<Decision, 'waitsOn' | 'owner'>): string {
  const w = d.waitsOn;
  if (!w) return d.owner ? `Proposed. Waiting for ${d.owner} to accept or decline it.` : 'Proposed. Waiting for its decision makers to accept or decline it.';
  if (!w.rulers.length) return `Proposed. Nobody can approve this yet. Ask an admin.${w.escalated ? ' It is overdue, so the level above can approve it too.' : ''}`;
  const many = w.needs > 1 ? ` It needs ${w.needs} approvals and has ${w.approvals.length}.` : '';
  return `Proposed. Waiting for ${w.needs === 1 && w.rulers.length > 1 ? 'one of ' : ''}${w.rulers.join(', ')} to accept or decline it.${many}${w.escalated ? ' It is overdue, so the level above can approve it too.' : ''}`;
}
