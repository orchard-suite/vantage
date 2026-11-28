/**
 * The Work tab's narrowing and its acts on many cards. The filter form
 * narrows a kind by owner, holder, scope, a label, and due, as a plain GET
 * the find verb answers. A person who writes the workspace selects cards
 * and assigns, delegates, moves, or labels them at once: the page sends one
 * call per card, each its own event through the same gate as a single
 * move, and says which landed and which were refused.
 */
import type { AccessibleWorkspace } from '../authz.ts';
import type { KindRow } from '../tracking/kinds.ts';
import type { DueFilter } from '../tracking/due.ts';
import { escapeHtml } from './html.ts';

/** What the tab is narrowed by, beside its state and due chips. */
export interface WorkFilters {
  /** me, an email, or team:<slug>. */
  readonly owner?: string | undefined;
  /** me, or an email. */
  readonly holder?: string | undefined;
  /** A scope's id: the items in it and every scope under it. */
  readonly scope?: string | undefined;
  /** A label as name:value. */
  readonly label?: string | undefined;
}

/** The filters a query string asks for; a label that is not name:value is left out. */
export function filtersOf(q: Readonly<Record<string, string>>): WorkFilters {
  const pick = (k: string): string | undefined => (q[k]?.trim() ? q[k]!.trim().slice(0, 200) : undefined);
  const label = pick('label');
  return { owner: pick('owner'), holder: pick('holder'), scope: pick('scope'), label: label && /^[a-z][a-z0-9_]*:.+$/.test(label) ? label : undefined };
}

/** The label filter as find takes it. */
export function labelFilter(f: WorkFilters): Record<string, string> {
  if (!f.label) return {};
  const at = f.label.indexOf(':');
  return { [f.label.slice(0, at)]: f.label.slice(at + 1) };
}

/** The filter form: a GET that keeps the kind, the state, the look, and the due chip. */
export function filterForm(ws: AccessibleWorkspace, k: KindRow, f: WorkFilters, keep: { readonly state?: string | undefined; readonly look?: string | undefined; readonly due?: DueFilter | undefined }, scopes: readonly string[]): string {
  const hidden = Object.entries({ tab: 'work', kind: k.prefix, state: keep.state, look: keep.look, due: keep.due }).filter(([, v]) => v).map(([n, v]) => `<input type="hidden" name="${n}" value="${escapeHtml(String(v))}">`).join('');
  const text = (name: string, label: string, hint: string, value: string | undefined): string => `<label class="wf-f"><span class="caps">${label}</span><input class="field" name="${name}" value="${escapeHtml(value ?? '')}" placeholder="${escapeHtml(hint)}"></label>`;
  const choices = k.definition.labels.filter((l) => l.type === 'choice' && l.name !== 'horizon').flatMap((l) => (l.choices ?? []).map((c) => `${l.name}:${c}`));
  const scopeSel = scopes.length ? `<label class="wf-f"><span class="caps">Scope</span><select class="field" name="scope"><option value="">Any</option>${scopes.map((s) => `<option${f.scope === s ? ' selected' : ''}>${escapeHtml(s)}</option>`).join('')}</select></label>` : '';
  const labelSel = choices.length ? `<label class="wf-f"><span class="caps">Label</span><select class="field" name="label"><option value="">Any</option>${choices.map((c) => `<option${f.label === c ? ' selected' : ''}>${escapeHtml(c)}</option>`).join('')}</select></label>` : '';
  const on = Boolean(f.owner || f.holder || f.scope || f.label);
  return `<form class="wf" method="get" action="/w/${encodeURIComponent(ws.slug)}" aria-label="Narrow the items">${hidden}${text('owner', 'Owner', 'me, an email, or team:slug', f.owner)}${text('holder', 'Holder', 'me or an email', f.holder)}${scopeSel}${labelSel}<button class="btn sm">Narrow</button>${on ? `<a class="link" href="/w/${encodeURIComponent(ws.slug)}?tab=work&amp;kind=${encodeURIComponent(k.prefix)}">Clear</a>` : ''}</form>`;
}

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
.wb{position:sticky;top:8px;z-index:2;display:flex;flex-wrap:wrap;gap:8px 14px;align-items:center;padding:10px 12px;margin:0 0 12px;border:1px solid var(--accent);border-radius:var(--r-l);background:var(--panel)}
.wb[hidden]{display:none}
.wb-g{display:flex;gap:6px;align-items:center}
.wb-g .field{height:30px;min-width:120px}
.wb-say{flex-basis:100%;margin:0;color:var(--muted);font-size:var(--fs-s)}
.wb-say:empty{display:none}
.sel-row{display:flex;align-items:center;gap:10px;padding-left:12px;border-top:1px solid var(--line)}
.sel-row:first-child{border-top:none}
.sel-row>.dec-row{flex:1;border-top:none;padding-left:4px}
.work-card .wb-pick{align-self:flex-start}
`;
