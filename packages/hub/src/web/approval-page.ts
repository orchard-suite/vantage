/**
 * One approval that waits on the reader in another system (VAN-5013), as the
 * Inbox's pane and as a page of its own: who asked, why, its round and the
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

/**
 * The inputs this page draws: one line, several lines, a switch, and one value of a fixed list. In a list's row
 * only text is drawn, as one line named by its placeholder, the way a ruling row asks why.
 */
function drawn(name: string, def: ApprovalInput, id: string, row: boolean): string | undefined {
  const label = escapeHtml(def.title ?? name);
  const req = def.required ? ' required' : '';
  const at = `id="${id}" name="${escapeHtml(name)}"`;
  if (def.many) return undefined;
  if (row) return def.type === 'string' || def.type === 'text' || def.type === 'markdown' ? `<input class="field" ${at} maxlength="2000" placeholder="${label}" aria-label="${label}"${req}>` : undefined;
  if (def.type === 'string') return `<label class="ap-in" for="${id}"><span>${label}</span><input class="field" ${at} maxlength="500"${req}></label>`;
  if (def.type === 'text' || def.type === 'markdown') return `<label class="ap-in" for="${id}"><span>${label}</span><textarea class="field" ${at} rows="2" maxlength="2000"${req}></textarea></label>`;
  if (def.type === 'boolean') return `<label class="ap-in ap-check" for="${id}"><input type="checkbox" ${at} data-kind="boolean"><span>${label}</span></label>`;
  if (def.type === 'enum' && Array.isArray(def.values)) return `<label class="ap-in" for="${id}"><span>${label}</span><select class="field" ${at}${req}>${def.required ? '' : '<option value=""></option>'}${def.values.map((v) => `<option>${escapeHtml(v)}</option>`).join('')}</select></label>`;
  return undefined;
}

/** One act as a form, or a link to the owning system when it asks for what this page does not draw; in a row, nothing then, and the pane has it. */
function actForm(a: Approval, act: ApprovalAction, i: number, primary: boolean, row = false): string {
  const id = row ? `apr-${a.key.replace(/[^a-z0-9]+/gi, '-')}-${i}` : `ap-${i}`;
  const fields = Object.entries(act.inputs).map(([name, def], j) => drawn(name, def, `${id}-${j}`, row));
  if (fields.some((f) => f === undefined)) {
    if (row) return '';
    return a.url ? `<a class="btn sm" href="${escapeHtml(a.url)}" target="_blank" rel="noopener">${escapeHtml(act.title)} in ${escapeHtml(a.source)}${ico('out', 12)}</a>` : '';
  }
  const title = act.description ? ` title="${escapeHtml(act.description)}"` : '';
  return `<form class="ap-act" data-approval="${escapeHtml(a.key)}" data-action="${escapeHtml(act.id)}">${fields.join('')}<button class="btn sm${primary ? ' primary' : ''}"${title}>${escapeHtml(act.title)}</button></form>`;
}

/** The acts under an approval's row in a list, so the reader decides it there; empty when none can be drawn in a row. */
export function approvalRow(a: Approval): string {
  const acts = a.actions.map((act, i) => actForm(a, act, i, i === 0, true)).filter(Boolean);
  return acts.length ? `<div class="work-actions ap-acts ap-row-acts" aria-label="Decide ${escapeHtml(a.title)}">${acts.join('')}<p class="work-error" role="alert" hidden></p></div>` : '';
}

const fact = (term: string, value: string): string => `<dt>${escapeHtml(term)}</dt><dd>${value}</dd>`;

/** The pane's body; the route wraps it in the pane or the app frame. */
export function approvalBody(a: Approval): string {
  const crumbs = `<nav class="crumbs" aria-label="Breadcrumb"><a href="/">Inbox</a>${ico('right', 12)}<span>${escapeHtml(a.source)}</span>${a.url ? `<a class="ap-out" href="${escapeHtml(a.url)}" target="_blank" rel="noopener">Open in ${escapeHtml(a.source)}${ico('out', 12)}</a>` : ''}</nav>`;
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
  return `<nav class="crumbs" aria-label="Breadcrumb"><a href="/">Inbox</a></nav><p class="none-here"><b>This no longer waits on you.</b> Someone decided it, it was withdrawn, or it is not yours to decide.</p>`;
}

/** Runs one act; a row it was decided from leaves its list, and a pane or page shows the Inbox. A refusal stays on the form, in the system's own words. */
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
    const acts = f.closest('.ap-acts');
    if (res.ok && j.state !== 'failed') {
      if (!acts.classList.contains('ap-row-acts')) return (location.href = location.pathname === '/approval' ? '/' : location.pathname);
      const row = acts.previousElementSibling;
      if (row?.classList.contains('ib-row')) row.remove();
      return acts.remove();
    }
    for (const b of f.closest('.ap-acts').querySelectorAll('button')) b.disabled = false;
    if (err) { err.textContent = (j.message || j.error || 'That did not go through; try again.') + (j.link ? ' ' + j.link : ''); err.hidden = false; }
  });
})();
`;
