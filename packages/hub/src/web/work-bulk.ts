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

/** The one filter bar, as the page draws it. */
export interface FilterBar {
  /** Where the query goes, as a plain GET, with the fields it keeps. */
  readonly action: string;
  readonly keep: Readonly<Record<string, string>>;
  readonly query: string;
  /** The menus beside it: states, owner, holder, due dates. */
  readonly menus: readonly { readonly label: string; readonly items: FilterMenu }[];
  readonly saved: readonly { readonly label: string; readonly href: string }[];
  /** The query typed, which the bar offers to save. */
  readonly save?: string;
  readonly clear?: string;
  readonly error?: string;
  /** It starts folded until the reader opens it. */
  readonly folded: boolean;
}

/**
 * The one filter bar: the item query as a plain GET that keeps the view and
 * the narrowing in force, a menu of the kind's states, a menu of due dates
 * for a kind that reads them, the saved queries, and saving the one typed.
 */
export function filterBar(ws: Pick<AccessibleWorkspace, 'slug'>, k: KindRow | undefined, f: WorkFilters, keep: FilterKeep, saved: readonly SavedQuery[], menus: { readonly states?: FilterMenu; readonly due?: FilterMenu; readonly owner?: FilterMenu; readonly holder?: FilterMenu; readonly clear?: string; readonly folded: boolean }, error?: string): FilterBar {
  const kept = Object.fromEntries(Object.entries({ tab: 'work', kind: k?.address, view: keep.view, look: keep.look, state: keep.state, due: keep.due, fact: keep.fact }).filter((e): e is [string, string] => Boolean(e[1])));
  const base = `/w/${encodeURIComponent(ws.slug)}?tab=work${k ? `&kind=${encodeURIComponent(k.address.slice(k.address.indexOf('/') + 1))}` : ''}${keep.view ? `&view=${encodeURIComponent(keep.view)}` : ''}${keep.look ? `&look=${encodeURIComponent(keep.look)}` : ''}`;
  const named: [string, FilterMenu | undefined][] = [['Any state', menus.states], ['Any owner', menus.owner], ['Anyone working on it', menus.holder], ['Any due date', menus.due]];
  return {
    action: `/w/${encodeURIComponent(ws.slug)}`,
    keep: kept,
    query: f.query ?? '',
    menus: named.filter((m): m is [string, FilterMenu] => Boolean(m[1]?.length)).map(([label, items]) => ({ label, items })),
    saved: saved.map((x) => ({ label: x.name, href: `${base}&query=${encodeURIComponent(`saved: ${x.slug}`)}` })),
    ...(f.query ? { save: f.query } : {}),
    ...(menus.clear ? { clear: menus.clear } : {}),
    ...(error ? { error } : {}),
    folded: menus.folded,
  };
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
