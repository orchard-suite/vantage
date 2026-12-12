/**
 * The Work tab's one filter bar and its acts on many rows. The bar
 * narrows a kind with the item query (VAN-3042), the one language every
 * list, roadmap, and agent reads, as a plain GET; a link made before with
 * owner, holder, scope, or label reads as the same query. The query shows
 * as chips, one per clause, each a link without it, and the bar saves the
 * query in force as a view (work-saved.ts). A person who
 * writes the workspace selects rows and moves, assigns, delegates, or
 * labels them at once: the page sends one call per row, each its own event
 * through the same gate as a single move, and says which landed and which
 * were refused.
 */
import type { AccessibleWorkspace } from '../authz.ts';
import type { KindRow } from '../tracking/kinds.ts';
import type { DueFilter } from '../tracking/due.ts';
import { allOf, parseQuery, queryText } from '../tracking/query.ts';
import type { Fact } from '../tracking/facts.ts';
import type { Mark } from './list/model.ts';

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
export type FilterMenu = readonly { readonly label: string; readonly href: string; readonly checked: boolean; readonly lead?: Mark }[];

/** One clause of the query in force, as a chip: its field and value, the text it adds back, and the address without it. */
export interface FilterToken {
  readonly field?: string;
  readonly value: string;
  readonly not?: true;
  readonly text: string;
  readonly drop: string;
}

/**
 * The query split into the pieces a person changes one at a time: each
 * clause, each word, each group of alternatives, and the order. A query
 * that does not parse is one piece, as typed, so the bar never loses it.
 */
export function queryPieces(query: string | undefined): { readonly field?: string; readonly value: string; readonly not?: true; readonly text: string }[] {
  if (!query?.trim()) return [];
  try {
    const q = parseQuery(query);
    if (q.change.length || q.columns.length || q.limit !== undefined || q.page !== undefined || q.after) return [{ value: query, text: query }];
    const one = (b: Parameters<typeof queryText>[0]): string => queryText(b);
    return [
      ...q.clauses.map((c) => ({ field: c.field, value: c.value, ...(c.not ? { not: true as const } : {}), text: one({ clauses: [c], words: [], columns: [] }) })),
      ...q.words.map((w) => ({ value: w, text: one({ clauses: [], words: [w], columns: [] }) })),
      ...(q.any ?? []).map((alts) => {
        const text = one({ clauses: [], words: [], any: [alts], columns: [] });
        return { value: text, text };
      }),
      ...(q.sort ? [{ field: 'sort', value: `${q.sort.desc ? '-' : ''}${q.sort.by}`, text: `sort: ${q.sort.desc ? '-' : ''}${q.sort.by}` }] : []),
    ];
  } catch {
    return [{ value: query, text: query }];
  }
}

/** The one filter bar, as the page draws it. */
export interface FilterBar {
  /** Where the query goes, as a plain GET, with the fields it keeps. */
  readonly action: string;
  readonly keep: Readonly<Record<string, string>>;
  readonly query: string;
  /** The query in force as chips; the input adds to them. */
  readonly tokens: readonly FilterToken[];
  /** What the empty input says: the fields this list reads. */
  readonly hint: string;
  /** The menus beside it: states, owner, holder, due dates. */
  readonly menus: readonly { readonly label: string; readonly items: FilterMenu }[];
  readonly clear?: string;
  readonly error?: string;
}

/** The label fields the input's hint names first, when the list reads them. */
const HINTED = ['area', 'size', 'priority', 'horizon'];

/**
 * A filter bar at any list: the query as chips, a plain GET to `action`
 * that keeps what the address names beside the query, and the menus
 * beside it.
 */
export function barAt(action: string, keep: Readonly<Record<string, string | undefined>>, query: string | undefined, hint: string, menus: FilterBar['menus'], more: { readonly clear?: string | undefined; readonly error?: string | undefined } = {}): FilterBar {
  const kept = Object.fromEntries(Object.entries(keep).filter((e): e is [string, string] => Boolean(e[1])));
  const pieces = queryPieces(query);
  const without = (i: number): string => {
    const p = new URLSearchParams(kept);
    const rest = pieces.filter((_, j) => j !== i).map((x) => x.text).join(' ');
    if (rest) p.set('query', rest);
    return `${action}?${p.toString()}`;
  };
  return { action, keep: kept, query: query ?? '', tokens: pieces.map((x, i) => ({ ...x, drop: without(i) })), hint, menus, ...(more.clear ? { clear: more.clear } : {}), ...(more.error ? { error: more.error } : {}) };
}

/**
 * The Work tab's filter bar: the item query, a menu of the kind's states,
 * its owners and holders, a menu of due dates for a kind that reads them,
 * and Clear.
 */
export function filterBar(ws: Pick<AccessibleWorkspace, 'slug'>, k: KindRow | undefined, f: WorkFilters, keep: FilterKeep, menus: { readonly states?: FilterMenu; readonly due?: FilterMenu; readonly owner?: FilterMenu; readonly holder?: FilterMenu; readonly clear?: string }, error?: string): FilterBar {
  const labels = (k?.definition.labels ?? []).map((l) => l.name);
  const hint = `Add a filter: ${[...HINTED.filter((n) => labels.includes(n)).map((n) => `${n}:`), 'holder:', 'state:'].slice(0, 3).join(', ')}`;
  const named: [string, FilterMenu | undefined][] = [['Any state', menus.states], ['Any owner', menus.owner], ['Anyone working on it', menus.holder], ['Any due date', menus.due]];
  return barAt(
    `/w/${encodeURIComponent(ws.slug)}`,
    { tab: 'work', kind: k ? k.address.slice(k.address.indexOf('/') + 1) : undefined, view: keep.view, look: keep.look, state: keep.state, due: keep.due, fact: keep.fact },
    f.query,
    hint,
    named.filter((m): m is [string, FilterMenu] => Boolean(m[1]?.length)).map(([label, items]) => ({ label, items })),
    { clear: menus.clear, error },
  );
}

/** The bar of acts on the selected rows, as the page draws it: the states to move to, the labels to set, and which take numbers. */
export interface BulkBar {
  readonly states: readonly { readonly label: string; readonly value: string }[];
  readonly labels: readonly { readonly label: string; readonly value: string }[];
  readonly numeric: readonly string[];
  /** The agent Hand to agents starts, by id and name; absent where no delegation covers the kind, and then the bar offers no hand-over (VAN-5043). */
  readonly hand?: { readonly agent: string; readonly name: string };
}

/** The bar of acts on the selected rows: move, assign, delegate to agents, and set a label. It floats at the foot of the page while rows are selected. */
export function bulkBar(k: KindRow, hand?: { readonly agent: string; readonly name: string }): BulkBar {
  return {
    ...(hand ? { hand } : {}),
    states: k.definition.states.map((s) => ({ label: s.text, value: s.id })),
    labels: k.definition.labels.filter((l) => l.type !== 'date' || l.name === 'due').map((l) => ({ label: l.title ?? l.name, value: l.name })),
    numeric: k.definition.labels.filter((l) => l.type === 'number' || l.type === 'money').map((l) => l.name),
  };
}

export const WORK_BULK_CSS = `
.wf{display:flex;flex-wrap:wrap;gap:8px;align-items:center;flex:1 1 420px;min-width:0;margin:0}
.wq{flex:1 1 260px;min-width:0;display:flex;flex-wrap:wrap;align-items:center;gap:6px;min-height:40px;padding:4px 6px;border:1px solid var(--line2);border-radius:var(--r-m);background:var(--bg)}
.wq:focus-within{border-color:var(--ink2)}
.wq-chip{display:inline-flex;align-items:stretch;max-width:100%;border-radius:var(--r-s);background:var(--press);color:var(--ink)}
.wq-t{display:inline-flex;align-items:center;gap:6px;min-height:28px;padding:0 4px 0 8px;border:0;background:none;font:inherit;font-size:var(--fs-s);color:inherit;cursor:text;text-align:left;overflow-wrap:anywhere}
.wq-t i{font-style:normal;color:var(--muted)}
.wq-x{display:inline-flex;align-items:center;justify-content:center;min-width:28px;border-left:1px solid var(--line);color:var(--muted)}
.wq-x:hover{color:var(--ink)}
.wq-in{flex:1 1 180px;min-width:0;display:flex}
.wq-in .field{width:100%;height:28px;border:0;background:none;box-shadow:none;outline:0}
.wq-err{margin:0;color:var(--bad-ink);flex-basis:100%}
.wq-say{color:var(--muted);font-size:var(--fs-s)}
@media (max-width:640px){.wq-t,.wq-in .field{min-height:44px}.wq-x{min-width:44px}}
.wb{position:fixed;left:50%;transform:translateX(-50%);bottom:16px;z-index:30;display:flex;flex-wrap:wrap;gap:8px 12px;align-items:center;justify-content:center;max-width:calc(100% - 32px);padding:8px 12px;border-radius:var(--r-l);background:var(--raise);box-shadow:var(--shadow3)}
.wb[hidden]{display:none}
.wb-g{display:flex;gap:6px;align-items:center}
.wb-g .field{height:28px;width:150px}
.wb .select .menu{top:auto;bottom:calc(100% + 4px)}
.wb-say{flex-basis:100%;margin:0;color:var(--muted);font-size:var(--fs-s);text-align:center}
.wb-say:empty{display:none}
@media (max-width:640px){.wb{left:8px;right:8px;transform:none;max-width:none;bottom:calc(72px + env(safe-area-inset-bottom))}.wb-g{flex:1 1 100%}.wb-g .field{flex:1;width:auto}}
`;
