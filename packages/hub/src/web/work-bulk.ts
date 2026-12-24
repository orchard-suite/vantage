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
import { rootOf, type KindRow } from '../tracking/kinds.ts';
import type { PlanChoice } from '../tracking/plans.ts';
import { NOT_WORK } from '../forecast/not-work.ts';
import { allOf, parseQuery, queryText } from '../tracking/query.ts';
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
  readonly look?: string | undefined;
}

/** A menu of links the bar offers beside the query, the one in force checked. */
export type FilterMenu = readonly { readonly label: string; readonly href: string; readonly checked: boolean; readonly lead?: Mark; readonly n?: number }[];

/** One clause of the query in force, as a chip: its field and value, the text it adds back, and the address without it. */
export interface FilterToken {
  readonly field?: string;
  readonly value: string;
  readonly not?: true;
  readonly text: string;
  readonly drop: string;
  /** The field and the value as a person reads them: Filed by, and a name for an address. */
  readonly label?: string;
  readonly shown?: string;
}

/**
 * The query split into the pieces a person changes one at a time: each
 * clause, each word, each group of alternatives, the order, and the
 * columns it asks for. A query
 * that does not parse is one piece, as typed, so the bar never loses it.
 */
export function queryPieces(query: string | undefined): { readonly field?: string; readonly value: string; readonly not?: true; readonly text: string }[] {
  if (!query?.trim()) return [];
  try {
    const q = parseQuery(query);
    if (q.change.length || q.limit !== undefined || q.page !== undefined || q.after) return [{ value: query, text: query }];
    const one = (b: Parameters<typeof queryText>[0]): string => queryText(b);
    return [
      ...q.clauses.map((c) => ({ field: c.field, value: c.value, ...(c.not ? { not: true as const } : {}), text: one({ clauses: [c], words: [], columns: [] }) })),
      ...q.words.map((w) => ({ value: w, text: one({ clauses: [], words: [w], columns: [] }) })),
      ...(q.any ?? []).map((alts) => {
        const text = one({ clauses: [], words: [], any: [alts], columns: [] });
        return { value: text, text };
      }),
      ...(q.sort ? [{ field: 'sort', value: `${q.sort.desc ? '-' : ''}${q.sort.by}`, text: `sort: ${q.sort.desc ? '-' : ''}${q.sort.by}` }] : []),
      ...(q.columns.length ? [{ field: 'columns', value: q.columns.join(','), text: one({ clauses: [], words: [], columns: q.columns }) }] : []),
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
    p.set('query', rest);
    return `${action}?${p.toString()}`;
  };
  return { action, keep: kept, query: query ?? '', tokens: pieces.map((x, i) => ({ ...x, drop: without(i) })), hint, menus, ...(more.clear ? { clear: more.clear } : {}), ...(more.error ? { error: more.error } : {}) };
}

/** The Work tab's query bar (VAN-5073): the query alone; its facets are work-facets.ts. */
export function filterBar(ws: Pick<AccessibleWorkspace, 'slug'>, f: WorkFilters, keep: FilterKeep, error?: string): FilterBar {
  const query = f.query;
  return barAt(`/w/${encodeURIComponent(ws.slug)}`, { tab: 'work', view: keep.view, look: keep.look }, query, 'Filter, or type a field like state:', [], { ...(query ? { clear: `/w/${encodeURIComponent(ws.slug)}?tab=work${keep.view ? `&view=${keep.view}` : ''}&query=` } : {}), error });
}

/** The bar of acts on the selected rows, as the page draws it: the states to move to, the labels to set, and which take numbers. */
export interface BulkBar {
  readonly states: readonly { readonly label: string; readonly value: string }[];
  readonly labels: readonly { readonly label: string; readonly value: string }[];
  readonly numeric: readonly string[];
  /** The agent Hand to agents starts, by id and name; absent where no delegation covers the kind, and then the bar offers no hand-over (VAN-5043). */
  readonly hand?: { readonly agent: string; readonly name: string };
  /** Across kinds, each kind's own bar by its address, for picked rows that are all of one kind. */
  readonly byKind?: Readonly<Record<string, BulkBar>>;
  /** The open plans of the space the work may join, drafts first; absent where the rows are not work a plan holds (VAN-3211). */
  readonly plans?: readonly PlanChoice[];
  /** The Plans list a new plan is made in, from the Plan menu, by its kind address and its space; absent where the reader may not make one there. */
  readonly newPlan?: NewPlan;
  /** The kind's types (story, bug, task), from its `type` choice; absent where it has none. */
  readonly types?: readonly string[];
}

/** Where a new plan goes: a space's Plans list (VAN-3211), which its first plan makes. */
export interface NewPlan {
  readonly kind: string;
  readonly slug: string;
}

/** A space's Plans list, for a new plan made from a selection. */
export const plansOf = (slug: string): NewPlan => ({ kind: `${slug}/plans`, slug });

/** The bar of acts on the selected rows: move, assign, delegate to agents, and set a label. It floats at the foot of the page while rows are selected. */
export function bulkBar(k: KindRow, hand?: { readonly agent: string; readonly name: string }, plans: readonly PlanChoice[] = [], newPlan?: NewPlan): BulkBar {
  const type = k.definition.labels.find((l) => l.name === 'type' && l.type === 'choice');
  const types = type?.choices ?? [];
  // Work a plan may hold gets the Plan menu where a plan is open or one may be made.
  const plannable = (plans.length || newPlan) && !(NOT_WORK as readonly string[]).includes(rootOf(k.definition) ?? '');
  return {
    ...(hand ? { hand } : {}),
    ...(plannable ? { plans, ...(newPlan ? { newPlan } : {}) } : {}),
    ...(types.length ? { types } : {}),
    states: k.definition.states.map((s) => ({ label: s.text, value: s.id })),
    // Type has its own menu, so the label menu leaves it out.
    labels: k.definition.labels.filter((l) => (l.type !== 'date' || l.name === 'due') && !(types.length && l === type)).map((l) => ({ label: l.title ?? l.name, value: l.name })),
    numeric: k.definition.labels.filter((l) => l.type === 'number' || l.type === 'money').map((l) => l.name),
  };
}

/** The acts on items of several kinds: each kind has its own states and labels, so only Assign, and Plan where every kind is work, are shared. */
export const SHARED_ACTS: BulkBar = { states: [], labels: [], numeric: [] };

export const WORK_BULK_CSS = `
.wq-ic{display:inline-flex;padding:0 2px 0 6px;color:var(--muted)}
.wf{display:flex;flex-wrap:wrap;gap:8px;align-items:center;flex:1 1 420px;min-width:0;margin:0}
.wq{flex:1 1 260px;min-width:0;display:flex;flex-wrap:wrap;align-items:center;gap:6px;min-height:40px;padding:4px 6px;border:1px solid var(--line2);border-radius:var(--r-m);background:var(--bg)}
.wq:focus-within{border-color:var(--ink2)}
.wq-n{margin-left:auto;padding:0 8px;color:var(--muted);font-size:var(--fs-s);white-space:nowrap;font-variant-numeric:tabular-nums}
.wq-chip{display:inline-flex;align-items:stretch;max-width:100%;border-radius:var(--r-s);background:var(--press);color:var(--ink)}
.wq-t{display:inline-flex;align-items:center;gap:6px;min-height:28px;padding:0 4px 0 8px;border:0;background:none;font:inherit;font-size:var(--fs-s);color:inherit;cursor:text;text-align:left;overflow-wrap:anywhere}
.wq-t i{font:var(--fs-s) var(--mono);font-style:normal;color:var(--accent-ink)}
.wq-x{display:inline-flex;align-items:center;justify-content:center;min-width:28px;border-left:1px solid var(--line);color:var(--muted)}
.wq-x:hover{color:var(--ink)}
.wq-in{flex:1 1 180px;min-width:0;display:flex}
.wq-in .field{width:100%;height:28px;border:0;background:none;box-shadow:none;outline:0}
.wq-say{color:var(--muted);font-size:var(--fs-s)}
@media (max-width:640px){.wq-t,.wq-in .field{min-height:44px}.wq-x{min-width:44px}.wq-n,.wq>.btn{display:none}.wq-in{flex:1 1 0;min-width:24px}}
.wb{position:sticky;align-self:center;bottom:16px;z-index:30;display:flex;flex-wrap:wrap;gap:6px;align-items:center;justify-content:center;max-width:calc(100% - 32px);padding:6px 6px 6px 14px;border:1px solid var(--line2);border-radius:var(--r-l);background:var(--raise);box-shadow:var(--shadow3)}
.wb[hidden]{display:none}
.wb-n{margin-right:6px;font-weight:var(--w-strong)}
.wb .pop-at>.btn{gap:6px}
.wb .pop{top:auto;bottom:calc(100% + 8px);left:50%;right:auto;transform:translateX(-50%);width:300px}
.wb-pop{display:flex;flex-direction:column;gap:8px;padding:10px}
.wb-pop .field{width:100%}
.wb-to{display:flex;flex-wrap:wrap;gap:6px}
.wb-st{color:var(--muted);font-size:var(--fs-xs)}
.wb-new{display:flex;flex-direction:column;gap:8px;padding-bottom:10px;border-bottom:1px solid var(--line)}
.wb-dates{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:8px}
.wb-dates .field{min-width:0;width:100%}
.wb-dates label{display:flex;flex-direction:column;gap:4px;color:var(--muted);font-size:var(--fs-xs)}
.wb .select .menu{top:auto;bottom:calc(100% + 4px)}
.wb .pop:has(.wb-plan){width:380px;max-height:calc(100vh - 120px);overflow:auto}
.wb-plan{gap:0;padding:12px}
.wb-grab{display:none}
.wpc{display:flex;flex-direction:column;margin-bottom:12px;padding:10px;border:1px solid var(--line);border-radius:var(--r-m)}
.wpc h4{margin:0 0 8px;color:var(--warn-ink);font-size:var(--fs-s);font-weight:var(--w-strong)}
.wpc-it{padding:8px 0;border-top:1px solid var(--line)}
.wpc-it:first-of-type{padding-top:0;border-top:0}
.wpc-it p{margin:0 0 7px;color:var(--ink2);font-size:var(--fs-s);line-height:1.4}
.wpc-it p b{color:var(--ink);font-weight:var(--w-strong)}
.wpc-short{display:none}
.wpc-seg{display:flex;flex-wrap:wrap;gap:6px}
.wpc-seg .btn.on{border-color:var(--accent);background:var(--accent-soft);color:var(--ink)}
.wpl-h{margin:2px 0 6px;color:var(--muted);font-size:var(--fs-xs);font-weight:var(--w-strong);letter-spacing:.04em;text-transform:uppercase}
.wpl+.wpl-h{margin-top:12px}
.wpl-r{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:7px 0;border-top:1px solid var(--line)}
.wpl-r>span{display:flex;flex-direction:column;min-width:0}
.wpl-r b{color:var(--ink);font-size:var(--fs-s);font-weight:var(--w-strong);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.wpl-r small{color:var(--muted);font-size:var(--fs-xs)}
.wpl-r .btn{flex:none}
.wb-plan .wb-new{padding-bottom:0;border-bottom:0}
.wpl-out{all:unset;box-sizing:border-box;margin-top:12px;padding-top:10px;border-top:1px solid var(--line);color:var(--muted);font-size:var(--fs-xs);text-align:center;text-decoration:underline;text-underline-offset:3px;cursor:pointer}
.wpl-out:hover{color:var(--ink)}
.wpl-out:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
.wpl-out:disabled{cursor:default;opacity:.6}
@media (max-width:640px){
.wb .pop:has(.wb-plan){position:fixed;left:0;right:0;bottom:calc(64px + env(safe-area-inset-bottom));top:auto;transform:none;width:auto;max-width:none;max-height:72vh;border-radius:var(--r-xl) var(--r-xl) 0 0}
.wb-grab{display:block;width:36px;height:4px;margin:0 auto 10px;border-radius:var(--r-2xs);background:var(--line2)}
.wpc-long{display:none}
.wpc-short{display:inline}
}
.wb-say{flex-basis:100%;margin:0;color:var(--muted);font-size:var(--fs-s);text-align:center}
.wb-say:empty{display:none}
.work-page:has(.wb:not([hidden])) .ls-at,.mw-page:has(.wb:not([hidden])) .ls-at{padding-bottom:64px}
@media (max-width:640px){.wb{position:fixed;left:8px;right:8px;max-width:none;flex-wrap:nowrap;bottom:calc(72px + env(safe-area-inset-bottom))}.wb .pop-at>.btn{width:44px;height:44px;justify-content:center}.wb .pop-l{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}.wb .pop{position:fixed;left:8px;right:8px;width:auto;transform:none;bottom:calc(136px + env(safe-area-inset-bottom))}}
`;
