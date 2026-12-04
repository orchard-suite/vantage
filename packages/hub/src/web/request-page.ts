/**
 * A space's front door at /request/<space>, or /request/<PREFIX> (VAN-3029,
 * VAN-3103): the space's members and the filers it names (VAN-2027) file
 * a request with a title and what they need. It is a
 * put of the kind, through the same verb every door calls; triage sets its
 * scope, owner, and size.
 */
import { escapeHtml } from './html.ts';
import { ico } from './icons.ts';

export function requestBody(kind: { readonly prefix: string; readonly name: string }, workspace: string, scope: string | null): string {
  return `<nav class="crumbs" aria-label="Breadcrumb"><span aria-current="page">${escapeHtml(kind.name)}</span></nav>
<section class="hello"><h1>Ask ${escapeHtml(kind.name)}</h1><p>Say what you need and why. ${scope ? `It goes to ${escapeHtml(scope)}. They` : 'Someone'} will pick an owner and a size, and you hear when it moves.</p></section>
<form class="work-note" data-request="${escapeHtml(kind.prefix)}" data-ws="${escapeHtml(workspace)}"><label for="rq-title">What you need</label><input class="field" id="rq-title" name="title" maxlength="200" required placeholder="A short sentence">
<label for="rq-body">Why, and anything else they should know</label><textarea class="field" id="rq-body" name="body" rows="6" maxlength="20000"></textarea>
<button class="btn primary sm">${ico('plus', 15)}File the request</button><p class="work-error" role="alert" hidden></p></form>`;
}

/** Files the request through the put verb, with one key per form, then opens it. */
export const REQUEST_SCRIPT = `(() => {
  const f = document.querySelector('form[data-request]');
  if (!f) return;
  const csrf = document.querySelector('meta[name=csrf]')?.content ?? '';
  const key = crypto.randomUUID();
  f.addEventListener('submit', async (e) => {
    e.preventDefault();
    const err = f.querySelector('[role=alert]');
    const res = await fetch('/api/v1/items', { method: 'PUT', headers: { 'content-type': 'application/json', 'x-csrf-token': csrf, 'idempotency-key': key }, body: JSON.stringify({ kind: f.dataset.request, title: f.querySelector('[name=title]').value, body: f.querySelector('[name=body]').value }) });
    const j = await res.json().catch(() => ({}));
    if (res.ok && j.key) return location.assign('/w/' + encodeURIComponent(f.dataset.ws) + '/work/' + encodeURIComponent(j.key));
    err.textContent = j.details?.say || j.message || j.error || 'Could not send. Try again.';
    err.hidden = false;
  });
})();`;
