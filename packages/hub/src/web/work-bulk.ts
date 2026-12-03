/**
 * The Work tab's one filter bar and its acts on many rows. The bar
 * narrows a kind with the item query (VAN-3042), the one language every
 * list, roadmap, and agent reads, as a plain GET; a link made before with
 * owner, holder, scope, or label reads as the same query. Saved queries
 * sit in a menu beside it, and the bar saves the one typed. A person who
 * writes the workspace selects rows and moves, assigns, delegates, or
 * labels them at once: the page sends one call per row, each its own event
 * through the same gate as a single move, and says which landed and which
 * were refused.
 */
import type { AccessibleWorkspace } from '../authz.ts';
import type { KindRow } from '../tracking/kinds.ts';
import type { DueFilter } from '../tracking/due.ts';
import type { SavedQuery } from '../tracking/saved-query.ts';
import { allOf } from '../tracking/query.ts';
import type { Fact } from '../tracking/facts.ts';
import { escapeHtml } from './html.ts';
import { ico } from './icons.ts';
import { menuButton } from './grammar.ts';

/** What the tab is narrowed by, beside its state and due chips: the item query. */
export interface WorkFilters {
  readonly query?: string | undefined;
}

/** The query a link asks for; owner, holder, scope, and label from a link made before become its clauses. */
export function filtersOf(q: Readonly<Record<string, string>>): WorkFilters {
  const pick = (k: string): string | undefined => (q[k]?.trim() ? q[k]!.trim().slice(0, 2000) : undefined);
  const quote = (v: string): string => (/\s/.test(v) ? `"${v.replace(/"/g, '')}"` : v);
  const label = pick('label');
  const old = [
    ...(['owner', 'holder', 'scope'] as const).flatMap((k) => (pick(k) ? [`${k}: ${quote(pick(k)!)}`] : [])),
    ...(label && /^[a-z][a-z0-9_]*:.+$/.test(label) ? [`label: ${quote(`${label.slice(0, label.indexOf(':'))}=${label.slice(label.indexOf(':') + 1)}`)}`] : []),
  ];
  const query = allOf(pick('query'), ...old);
  return query ? { query } : {};
}

/** What the filter bar keeps when the query changes. */
export interface FilterKeep {
  readonly view?: string | undefined;
  readonly state?: string | undefined;
  readonly due?: DueFilter | undefined;
  readonly fact?: Fact | undefined;
  readonly look?: string | undefined;
}

/** A menu of links the bar offers beside the query, the one in force checked. */
export type FilterMenu = readonly { readonly label: string; readonly href: string; readonly checked: boolean; readonly lead?: string }[];

/**
 * The one filter bar: the item query as a plain GET that keeps the view and
 * the narrowing in force, a menu of the kind's states, a menu of due dates
 * for a kind that reads them, the saved queries, and saving the one typed.
 */
export function filterForm(ws: AccessibleWorkspace, k: KindRow | undefined, f: WorkFilters, keep: FilterKeep, saved: readonly SavedQuery[], menus: { readonly states?: FilterMenu; readonly due?: FilterMenu; readonly owner?: FilterMenu; readonly holder?: FilterMenu; readonly clear?: string; readonly folded?: boolean }, error?: string): string {
  const hidden = Object.entries({ tab: 'work', kind: k?.prefix, view: keep.view, look: keep.look, state: keep.state, due: keep.due, fact: keep.fact }).filter(([, v]) => v).map(([n, v]) => `<input type="hidden" name="${n}" value="${escapeHtml(String(v))}">`).join('');
  const base = `/w/${encodeURIComponent(ws.slug)}?tab=work${k ? `&kind=${encodeURIComponent(k.prefix)}` : ''}${keep.view ? `&view=${encodeURIComponent(keep.view)}` : ''}${keep.look ? `&look=${encodeURIComponent(keep.look)}` : ''}`;
  const menu = (label: string, items: FilterMenu): string => menuButton({ label: items.find((i) => i.checked)?.label ?? label, ariaLabel: label, align: 'left', items: items.map((i) => ({ label: i.label, href: i.href, ...(i.lead ? { lead: i.lead } : {}) })) });
  const states = menus.states?.length ? menu('Any state', menus.states) : '';
  const due = menus.due?.length ? menu('Any due date', menus.due) : '';
  const owner = menus.owner?.length ? menu('Any owner', menus.owner) : '';
  const holder = menus.holder?.length ? menu('Anyone working on it', menus.holder) : '';
  const savedMenu = saved.length ? menuButton({ label: 'Saved queries', ariaLabel: 'Saved queries', align: 'left', items: saved.map((x) => ({ label: x.name, href: `${base}&query=${encodeURIComponent(`saved: ${x.slug}`)}` })) }) : '';
  const save = f.query ? `<form class="wf wq-save" data-save-query aria-label="Save this query"><input type="hidden" name="query" value="${escapeHtml(f.query)}"><input class="field" name="name" placeholder="Name it to save it" aria-label="Name for the saved query" required><button class="btn sm">Save</button><span class="wq-say" role="status"></span></form>` : '';
  const clear = menus.clear ? `<a class="btn ghost sm" href="${escapeHtml(menus.clear)}">Clear</a>` : '';
  return `<div class="work-bar" id="work-bar" role="search"${menus.folded ? " hidden" : ""}><form class="wf" method="get" action="/w/${encodeURIComponent(ws.slug)}" aria-label="Filter the items">${hidden}<label class="wq"><span class="sr-only">Query</span><input class="field" id="wq" name="query" value="${escapeHtml(f.query ?? '')}" placeholder="owner: me label: size=L sort: age" spellcheck="false"></label><button class="btn sm">Filter</button></form>${states}${owner}${holder}${due}${savedMenu}${clear}${save}${error ? `<p class="wq-err" role="alert">${escapeHtml(error)}</p>` : ''}</div>`;
}

/** Saves the typed query under a slug made from its name, then opens it by its link. */
export const SAVE_QUERY_SCRIPT = `
(() => {
  const form = document.querySelector('form[data-save-query]');
  if (!form) return;
  const csrf = document.querySelector('meta[name=csrf]')?.content ?? '';
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const name = form.querySelector('[name=name]').value.trim();
    const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 64);
    const say = form.querySelector('.wq-say');
    if (!slug) { say.textContent = 'Give it a name with a letter or a digit.'; return; }
    const res = await fetch('/api/v1/queries/' + encodeURIComponent(slug), { method: 'PUT', headers: { 'content-type': 'application/json', 'x-csrf-token': csrf }, body: JSON.stringify({ name, query: form.querySelector('[name=query]').value }) });
    const j = await res.json().catch(() => ({}));
    if (!res.ok) { say.textContent = j.details?.say || j.message || j.error || 'It was not saved.'; return; }
    say.textContent = 'Saved. Its link: ' + j.url;
  });
})();
`;

/** The bar of acts on the selected rows: move, assign, delegate to agents, and set a label. It floats at the foot of the page while rows are selected. */
export function bulkBar(k: KindRow): string {
  const states = k.definition.states.map((s) => ({ label: s.text, value: s.id }));
  const labels = k.definition.labels.filter((l) => l.type !== 'date' || l.name === 'due').map((l) => ({ label: l.title ?? l.name, value: l.name }));
  const numeric = k.definition.labels.filter((l) => l.type === 'number' || l.type === 'money').map((l) => l.name);
  return `<form class="wb" data-bulk data-numeric="${escapeHtml(numeric.join(' '))}" aria-label="Act on the selected items" hidden><span class="wb-g"><b class="wb-n" aria-live="polite">0 selected</b><button class="btn ghost sm" type="button" data-bulk-clear aria-label="Clear the selection">${ico('close', 14)}</button></span>
<span class="wb-g">${menuButton({ label: 'Move to', name: 'move', ariaLabel: 'Move the selected items to', items: states })}<input class="field" name="note" placeholder="Note, if the move needs one" aria-label="Note for the move"></span>
<span class="wb-g"><input class="field" name="owner" placeholder="me, an email, or team:slug" aria-label="New owner"><button class="btn sm" type="button" data-act="assign">${ico('user', 14)}Assign</button></span>
<button class="btn sm" type="button" data-act="delegate">${ico('floor', 14)}Delegate to agents</button>
${labels.length ? `<span class="wb-g">${menuButton({ label: 'Label', name: 'label', ariaLabel: 'Label to set', items: labels })}<input class="field" name="value" placeholder="Value, empty to clear" aria-label="Label value"><button class="btn sm" type="button" data-act="label">Set label</button></span>` : ''}
<p class="wb-say" role="status"></p></form>`;
}

/** Sends one call per selected row, in order, each with its own key; then says what landed and reloads when everything did. */
export const BULK_SCRIPT = `
(() => {
  const bar = document.querySelector('form[data-bulk]');
  if (!bar) return;
  const say = bar.querySelector('.wb-say');
  let label = '';
  const picked = () => [...document.querySelectorAll('.wb-pick:checked')].map((x) => x.dataset.key);
  const count = () => { const n = picked().length; bar.hidden = n === 0; bar.querySelector('.wb-n').textContent = n + ' selected'; };
  document.addEventListener('change', (e) => { if (e.target.classList && e.target.classList.contains('wb-pick')) count(); });
  const value = (n) => bar.querySelector('[name=' + n + ']')?.value.trim() ?? '';
  const numeric = (bar.dataset.numeric || '').split(' ');
  const once = () => ({ 'idempotency-key': crypto.randomUUID() });
  const acts = {
    move: (key, to) => vtSend('POST', '/api/v1/items/' + encodeURIComponent(key) + '/move', { to, ...(value('note') ? { note: value('note') } : {}) }, once()),
    assign: (key) => vtSend('PUT', '/api/v1/items', { item: key, owner: value('owner') || null }, once()),
    delegate: (key) => vtSend('PUT', '/api/v1/items', { item: key, delegate: true }, once()),
    label: (key) => { const v = value('value'); const n = Number(v); return vtSend('PUT', '/api/v1/items', { item: key, labels: { [label]: v === '' ? null : numeric.includes(label) && !Number.isNaN(n) ? n : v } }, once()); },
  };
  const run = async (act, arg) => {
    const keys = picked();
    if (!keys.length) return;
    if (act === 'label' && !label) { say.textContent = 'Pick a label first.'; return; }
    for (const x of bar.querySelectorAll('button')) x.disabled = true;
    let landed = 0;
    const refused = [];
    for (const key of keys) {
      try { await acts[act](key, arg); landed++; } catch (err) { refused.push(key + ': ' + err.message); }
    }
    say.textContent = landed + ' of ' + keys.length + ' landed' + (refused.length ? '. Refused: ' + refused.join('; ') : '.');
    for (const x of bar.querySelectorAll('button')) x.disabled = false;
    if (landed && !refused.length) location.reload();
  };
  bar.addEventListener('vt-pick', (e) => { const n = e.target.dataset.name; if (n === 'move') run('move', e.detail.value); if (n === 'label') label = e.detail.value; });
  bar.addEventListener('click', (e) => {
    if (e.target.closest('[data-bulk-clear]')) { document.querySelectorAll('.wb-pick:checked').forEach((x) => { x.checked = false; }); count(); return; }
    const b = e.target.closest('button[data-act]');
    if (b) run(b.dataset.act);
  });
})();
`;

export const WORK_BULK_CSS = `
.wf{display:flex;flex-wrap:wrap;gap:8px;align-items:center;flex:1 1 420px;min-width:0;margin:0}
.wq{flex:1 1 260px;min-width:0;display:flex}
.wq .field{width:100%;height:30px;font-family:var(--mono)}
.wq-err{margin:0;color:var(--bad-ink);flex-basis:100%}
.wq-say{color:var(--muted);font-size:var(--fs-s)}
.wq-save{flex:0 1 auto}
.wq-save .field{height:30px;min-width:140px}
.wb{position:fixed;left:50%;transform:translateX(-50%);bottom:16px;z-index:30;display:flex;flex-wrap:wrap;gap:8px 12px;align-items:center;justify-content:center;max-width:calc(100% - 32px);padding:8px 12px;border-radius:var(--r-l);background:var(--raise);box-shadow:var(--shadow3)}
.wb[hidden]{display:none}
.wb-g{display:flex;gap:6px;align-items:center}
.wb-g .field{height:28px;width:150px}
.wb .select .menu{top:auto;bottom:calc(100% + 4px)}
.wb-say{flex-basis:100%;margin:0;color:var(--muted);font-size:var(--fs-s);text-align:center}
.wb-say:empty{display:none}
@media (max-width:640px){.wb{left:8px;right:8px;transform:none;max-width:none;bottom:calc(72px + env(safe-area-inset-bottom))}.wb-g{flex:1 1 100%}.wb-g .field{flex:1;width:auto}}
`;
