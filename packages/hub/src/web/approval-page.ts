/**
 * One approval that waits on the reader in another system (VAN-5013), as the
 * Desk and as a page of its own: who asked, why, its round and the
 * approvals it has, and the acts its system opens to the reader. Each act
 * runs the record's own row action for them through the catalog, so every
 * rule stays with the system that owns the approval. An act that asks for an
 * input this page does not draw sends the reader to that system's page.
 */
import type { Approval, ApprovalAction, ApprovalInput } from '../catalog/ask.ts';
import { bodyHtml } from './decisions-page.ts';
import { clockOf } from '../day.ts';
import { escapeHtml } from './html.ts';
import { ico } from './icons.ts';

/** The address of one approval: its record's key, in the query, since a key holds slashes. */
export const approvalHref = (key: string): string => `/approval?key=${encodeURIComponent(key)}`;

/** The inputs this page draws: one line, several lines, a switch, and one value of a fixed list. */
function drawn(name: string, def: ApprovalInput, id: string): string | undefined {
  const label = escapeHtml(def.title ?? name);
  const req = def.required ? ' required' : '';
  const at = `id="${id}" name="${escapeHtml(name)}"`;
  if (def.many) return undefined;
  if (def.type === 'string') return `<label class="ap-in" for="${id}"><span>${label}</span><input class="field" ${at} maxlength="500"${req}></label>`;
  if (def.type === 'text' || def.type === 'markdown') return `<label class="ap-in" for="${id}"><span>${label}</span><textarea class="field" ${at} rows="2" maxlength="2000"${req}></textarea></label>`;
  if (def.type === 'boolean') return `<label class="ap-in ap-check" for="${id}"><input type="checkbox" ${at} data-kind="boolean"><span>${label}</span></label>`;
  if (def.type === 'enum' && Array.isArray(def.values)) return `<label class="ap-in" for="${id}"><span>${label}</span><select class="field" ${at}${req}>${def.required ? '' : '<option value=""></option>'}${def.values.map((v) => `<option>${escapeHtml(v)}</option>`).join('')}</select></label>`;
  return undefined;
}

/** One act as a form, or a link to the owning system when it asks for what this page does not draw. */
function actForm(a: Approval, act: ApprovalAction, i: number, primary: boolean): string {
  const id = `ap-${i}`;
  const fields = Object.entries(act.inputs).map(([name, def], j) => drawn(name, def, `${id}-${j}`));
  if (fields.some((f) => f === undefined)) {
    return a.url ? `<a class="btn sm" href="${escapeHtml(a.url)}" target="_blank" rel="noopener">${escapeHtml(act.title)} in ${escapeHtml(a.source)}${ico('out', 12)}</a>` : '';
  }
  const title = act.description ? ` title="${escapeHtml(act.description)}"` : '';
  return `<form class="ap-act" data-approval="${escapeHtml(a.key)}" data-action="${escapeHtml(act.id)}">${fields.join('')}<button class="btn sm${primary ? ' primary' : ''}"${title}>${escapeHtml(act.title)}</button></form>`;
}

const fact = (term: string, value: string): string => `<dt>${escapeHtml(term)}</dt><dd>${value}</dd>`;

/** The pane's body; the route wraps it in the pane or the app frame. */
export function approvalBody(a: Approval): string {
  const crumbs = `<nav class="crumbs" aria-label="Breadcrumb"><a href="/">Desk</a>${ico('right', 12)}<span>${escapeHtml(a.source)}</span>${a.url ? `<a class="ap-out" href="${escapeHtml(a.url)}" target="_blank" rel="noopener">Open in ${escapeHtml(a.source)}${ico('out', 12)}</a>` : ''}</nav>`;
  const at = new Date(a.requestedAt);
  const facts = [
    ...(a.kind ? [fact('Kind', escapeHtml(a.kind))] : []),
    ...(a.requester ? [fact('Asked by', escapeHtml(a.requester))] : []),
    ...(Number.isNaN(at.getTime()) ? [] : [fact('Asked', `<time datetime="${escapeHtml(at.toISOString())}">${escapeHtml(clockOf(at))}</time>`)]),
    ...(a.needed ? [fact('Approvals', escapeHtml(`${a.approvedBy.length} of ${a.needed}${a.approvedBy.length ? `: ${a.approvedBy.join(', ')}` : ''}`))] : []),
    ...(a.round && a.round > 1 ? [fact('Round', String(a.round))] : []),
  ].join('');
  // The reason is Markdown, as a record's body is, so it reads in a record body's styles: a plan the system fences as code shows in a box of its own.
  const reason = a.reason ? `<section class="ap-why" aria-label="Why it was asked"><h2>Why it was asked</h2><div class="dec-body">${bodyHtml('ap-why', a.reason, new Map())}</div></section>` : '';
  const acts = a.actions.map((act, i) => actForm(a, act, i, i === 0)).filter(Boolean);
  const decide = acts.length
    ? `<div class="work-actions ap-acts" aria-label="Decide">${acts.join('')}<p class="work-error" role="alert" hidden></p><p class="ap-hint">You act as yourself. ${escapeHtml(a.source)} decides by its own rules.</p></div>`
    : `<p class="none">Nothing here is yours to run on it.${a.url ? ` Decide it in <a href="${escapeHtml(a.url)}" target="_blank" rel="noopener">${escapeHtml(a.source)}</a>.` : ''}</p>`;
  return `${crumbs}<header class="ap-head"><span class="ref">${escapeHtml(a.source)}</span><h1>${escapeHtml(a.title)}</h1></header>${facts ? `<dl class="ap-facts">${facts}</dl>` : ''}${decide}${reason}`;
}

/** The page when the approval no longer waits on the reader: decided, withdrawn, or never theirs. */
export function approvalGone(): string {
  return `<nav class="crumbs" aria-label="Breadcrumb"><a href="/">Desk</a></nav><p class="none-here"><b>This no longer waits on you.</b> Someone decided it, it was withdrawn, or it is not yours to decide.</p>`;
}

/** Runs one act; its page then shows the Desk. A refusal stays on the form, in the system's own words. */
export const APPROVAL_SCRIPT = `
(() => {
  const csrf = document.querySelector('meta[name=csrf]')?.content ?? '';
  document.addEventListener('submit', async (e) => {
    const f = e.target.closest?.('form.ap-act');
    if (!f) return;
    e.preventDefault();
    const err = f.closest('.ap-acts')?.querySelector('.work-error');
    const inputs = {};
    for (const el of f.querySelectorAll('[name]')) {
      if (el.dataset.kind === 'boolean') inputs[el.name] = el.checked;
      else if (el.value !== '') inputs[el.name] = el.value;
    }
    for (const b of f.closest('.ap-acts').querySelectorAll('button')) b.disabled = true;
    const res = await fetch('/api/v1/approvals/act', { method: 'POST', headers: { 'content-type': 'application/json', 'x-csrf-token': csrf }, body: JSON.stringify({ key: f.dataset.approval, action: f.dataset.action, inputs }) });
    const j = await res.json().catch(() => ({}));
    if (res.ok && j.state !== 'failed') return (location.href = '/');
    for (const b of f.closest('.ap-acts').querySelectorAll('button')) b.disabled = false;
    if (err) { err.textContent = (j.details?.say || j.message || j.error || 'That did not go through; try again.') + (j.link ? ' ' + j.link : ''); err.hidden = false; }
  });
})();
`;
