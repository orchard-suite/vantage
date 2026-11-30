/**
 * The Work tab's narrowing and its acts on many cards. The query bar
 * narrows a kind with the item query (VAN-3042), the one language every
 * list, roadmap, and agent reads, as a plain GET; a link made before with
 * owner, holder, scope, or label reads as the same query. Saved queries
 * show as chips, and the bar saves the one typed. A person who writes the
 * workspace selects cards and assigns, delegates, moves, or labels them at
 * once: the page sends one call per card, each its own event through the
 * same gate as a single move, and says which landed and which were refused.
 */
import type { AccessibleWorkspace } from '../authz.ts';
import type { KindRow } from '../tracking/kinds.ts';
import type { DueFilter } from '../tracking/due.ts';
import type { SavedQuery } from '../tracking/saved-query.ts';
import type { Fact } from '../tracking/facts.ts';
import { escapeHtml } from './html.ts';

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
  const query = [pick('query'), ...old].filter(Boolean).join(' ');
  return query ? { query } : {};
}

/** The query bar: a GET that keeps the kind, the state, the look, and the due chip; the saved queries as chips; and saving the one typed. */
export function filterForm(ws: AccessibleWorkspace, k: KindRow | undefined, f: WorkFilters, keep: { readonly state?: string | undefined; readonly look?: string | undefined; readonly due?: DueFilter | undefined; readonly fact?: Fact | undefined }, saved: readonly SavedQuery[], error?: string): string {
  const hidden = Object.entries({ tab: 'work', kind: k?.prefix, state: keep.state, look: keep.look, due: keep.due, fact: keep.fact }).filter(([, v]) => v).map(([n, v]) => `<input type="hidden" name="${n}" value="${escapeHtml(String(v))}">`).join('');
  const base = `/w/${encodeURIComponent(ws.slug)}?tab=work${k ? `&amp;kind=${encodeURIComponent(k.prefix)}` : ''}${keep.look ? `&amp;look=${encodeURIComponent(keep.look)}` : ''}`;
  const chips = saved.length ? `<div class="reg-filters" role="group" aria-label="Saved queries">${saved.map((s) => `<a class="chip" href="${base}&amp;query=${encodeURIComponent(`saved: ${s.slug}`)}" title="${escapeHtml(s.text)}"${f.query === `saved: ${s.slug}` ? ' aria-pressed="true"' : ''}>${escapeHtml(s.name)}</a>`).join('')}</div>` : '';
  const save = f.query ? `<form class="wf wq-save" data-save-query aria-label="Save this query"><input type="hidden" name="query" value="${escapeHtml(f.query)}"><input class="field" name="name" placeholder="Name it to save it" aria-label="Name for the saved query" required><button class="btn sm">Save</button><span class="wq-say" role="status"></span></form>` : '';
  return `<form class="wf" method="get" action="/w/${encodeURIComponent(ws.slug)}" aria-label="Narrow the items">${hidden}<label class="wf-f wq"><span class="caps">Query</span><input class="field" name="query" value="${escapeHtml(f.query ?? '')}" placeholder="owner: me label: area=api sort: age" spellcheck="false"></label><button class="btn sm">Narrow</button>${f.query ? `<a class="link" href="${base}">Clear</a>` : ''}</form>${error ? `<p class="wq-err" role="alert">${escapeHtml(error)}</p>` : ''}${save}${chips}`;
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
    if (!res.ok) { say.textContent = j.message || j.error || 'It was not saved.'; return; }
    say.textContent = 'Saved. Its link: ' + j.url;
  });
})();
`;

/** The select box a card or a row carries for the acts on many. */
export const pickBox = (key: string): string => `<input class="wb-pick" type="checkbox" data-key="${escapeHtml(key)}" aria-label="Select ${escapeHtml(key)}">`;

/** The bar of acts on the selected cards: assign, delegate to agents, move, and set a label. */
export function bulkBar(k: KindRow): string {
  const states = k.definition.states.map((s) => `<option value="${escapeHtml(s.id)}">${escapeHtml(s.text)}</option>`).join('');
  const labels = k.definition.labels.filter((l) => l.type !== 'date' || l.name === 'due').map((l) => `<option value="${escapeHtml(l.name)}"${l.type === 'number' || l.type === 'money' ? ' data-number="1"' : ''}>${escapeHtml(l.name)}</option>`).join('');
  return `<form class="wb" data-bulk aria-label="Act on the selected items" hidden><b class="wb-n" aria-live="polite">0 selected</b>
<span class="wb-g"><input class="field" name="owner" placeholder="me, an email, or team:slug" aria-label="New owner"><button class="btn sm" type="button" data-act="assign">Assign</button></span>
<span class="wb-g"><button class="btn sm" type="button" data-act="delegate">Delegate to agents</button></span>
<span class="wb-g"><select class="field" name="to" aria-label="State to move to">${states}</select><input class="field" name="note" placeholder="Note, if the move needs one" aria-label="Note for the move"><button class="btn sm" type="button" data-act="move">Move</button></span>
${labels ? `<span class="wb-g"><select class="field" name="label" aria-label="Label">${labels}</select><input class="field" name="value" placeholder="Value, empty to clear" aria-label="Label value"><button class="btn sm" type="button" data-act="label">Set label</button></span>` : ''}
<p class="wb-say" role="status"></p></form>`;
}

/** Sends one call per selected card, in order, each with its own key; then says what landed and reloads when anything did. */
export const BULK_SCRIPT = `
(() => {
  const bar = document.querySelector('form[data-bulk]');
  if (!bar) return;
  const csrf = document.querySelector('meta[name=csrf]')?.content ?? '';
  const say = bar.querySelector('.wb-say');
  const picked = () => [...document.querySelectorAll('.wb-pick:checked')].map((x) => x.dataset.key);
  document.addEventListener('change', (e) => { if (!e.target.classList || !e.target.classList.contains('wb-pick')) return; const n = picked().length; bar.hidden = n === 0; bar.querySelector('.wb-n').textContent = n + ' selected'; });
  const call = async (method, url, body) => {
    const res = await fetch(url, { method, headers: { 'content-type': 'application/json', 'x-csrf-token': csrf, 'idempotency-key': crypto.randomUUID() }, body: JSON.stringify(body) });
    const j = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(j.message || j.error || 'refused');
    return j;
  };
  const value = (n) => bar.querySelector('[name=' + n + ']')?.value.trim() ?? '';
  const acts = {
    assign: (key) => call('PUT', '/api/v1/items', { item: key, owner: value('owner') || null }),
    delegate: (key) => call('PUT', '/api/v1/items', { item: key, delegate: true }),
    move: (key) => call('POST', '/api/v1/items/' + encodeURIComponent(key) + '/move', { to: value('to'), ...(value('note') ? { note: value('note') } : {}) }),
    label: (key) => { const v = value('value'); const n = Number(v); return call('PUT', '/api/v1/items', { item: key, labels: { [value('label')]: v === '' ? null : bar.querySelector('[name=label] option:checked')?.dataset.number && !Number.isNaN(n) ? n : v } }); },
  };
  bar.addEventListener('click', async (e) => {
    const b = e.target.closest && e.target.closest('button[data-act]');
    if (!b) return;
    const keys = picked();
    if (!keys.length) return;
    for (const x of bar.querySelectorAll('button')) x.disabled = true;
    let landed = 0;
    const refused = [];
    for (const key of keys) {
      try { await acts[b.dataset.act](key); landed++; } catch (err) { refused.push(key + ': ' + err.message); }
    }
    say.textContent = landed + ' of ' + keys.length + ' landed' + (refused.length ? '. Refused: ' + refused.join('; ') : '.');
    for (const x of bar.querySelectorAll('button')) x.disabled = false;
    if (landed && !refused.length) location.reload();
  });
})();
`;

export const WORK_BULK_CSS = `
.wf{display:flex;flex-wrap:wrap;gap:8px;align-items:flex-end;margin:0 0 12px}
.wf-f{display:flex;flex-direction:column;gap:4px}
.wf-f .field{height:30px;min-width:150px}
.wq{flex:1 1 320px}
.wq .field{width:100%;font-family:var(--mono)}
.wq-err{margin:0 0 12px;color:var(--bad-ink)}
.wq-say{color:var(--muted);font-size:var(--fs-s)}
.wb{position:sticky;top:8px;z-index:2;display:flex;flex-wrap:wrap;gap:8px 14px;align-items:center;padding:10px 12px;margin:0 0 12px;border:1px solid var(--accent);border-radius:var(--r-l);background:var(--panel)}
.wb[hidden]{display:none}
.wb-g{display:flex;gap:6px;align-items:center}
.wb-g .field{height:30px;min-width:120px}
.wb-say{flex-basis:100%;margin:0;color:var(--muted);font-size:var(--fs-s)}
.wb-say:empty{display:none}
.sel-row{display:flex;align-items:center;gap:10px;padding-left:12px;border-top:1px solid var(--line)}
.sel-row:first-child{border-top:none}
.sel-row>.dec-row{flex:1;border-top:none;padding-left:4px}
`;
