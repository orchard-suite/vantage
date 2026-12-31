/**
 * The Work tab's facets (VAN-5073): Type, Plan, Epic, and Owner, the places
 * every piece of work stands in (VAN-3211), then Kind, Filed by, State,
 * Working on it, and Created, each a menu whose every choice writes one clause of the query and
 * keeps the rest, so the query stays the one thing that says what the list
 * holds. A facet never makes a second row of chips: what it picked shows
 * in the query bar. Each choice says how many of the space's items it
 * holds. Pure.
 */
import type { IconName } from './icons.ts';
import type { KindRow } from '../tracking/kinds.ts';
import { jobOf } from '../tracking/kinds.ts';
import { typeSaid } from '../tracking/kind-words.ts';
import { clauseText } from '../tracking/query.ts';
import type { ItemState } from '../tracking/state.ts';
import { nameOf } from './people.ts';
import type { FilterMenu } from './work-bulk.ts';
import { kindWords } from './work-day.ts';
import { valueOf, whoMenus, withClause, type Who } from './work-who.ts';

/** One facet: its name, the choice in force when one is, and its choices. */
export interface Facet {
  readonly label: string;
  readonly icon: IconName;
  readonly on?: string;
  readonly items: FilterMenu;
}

/** What the facets count from: the space's items by kind, filer, and state, before the query narrows them. */
export interface FacetCounts {
  readonly kinds: Readonly<Record<string, number>>;
  /** By the filer's address; `nobody` for what the hub made. */
  readonly askers: Readonly<Record<string, number>>;
  /** By state id for one kind, else by state class. */
  readonly states: Readonly<Record<string, number>>;
  /** By the places every piece of work stands in (VAN-3211), each by the value its clause names; `none` for work in none. */
  readonly types?: Readonly<Record<string, number>>;
  readonly plans?: Readonly<Record<string, number>>;
  readonly epics?: Readonly<Record<string, number>>;
  /** By the owner's address or `team:<slug>`. */
  readonly owners?: Readonly<Record<string, number>>;
  /** Each plan's and epic's title, by its key. */
  readonly titles?: Readonly<Record<string, string>>;
}

/** A place's menu: any, then each value the space's work holds, the most first, work in none last. */
function placeMenu(field: string, any: string, none: string, counts: Readonly<Record<string, number>> | undefined, q: string | undefined, to: (fields: readonly string[], put?: string) => string, name: (v: string) => string, clause: (v: string) => string = (v) => v): FilterMenu | undefined {
  if (!counts) return undefined;
  const on = valueOf(q, field);
  const values = Object.entries(counts).sort((a, b) => (a[0] === 'none' ? 1 : b[0] === 'none' ? -1 : b[1] - a[1]));
  // A place no piece of work stands in yet offers nothing to narrow by.
  if (!values.some(([v]) => v !== 'none')) return undefined;
  return [{ label: any, href: to([field]), checked: !on }, ...values.map(([v, n]) => ({ label: v === 'none' ? none : name(v), n, href: to([field], clauseText({ field, value: clause(v) })), checked: on?.toLowerCase() === clause(v).toLowerCase() }))];
}

const CLASS_TEXT: readonly [ItemState['class'], string][] = [
  ['not-started', 'Not started'],
  ['in-progress', 'In progress'],
  ['done', 'Done'],
  ['parked', 'Set aside'],
];

const CREATED: readonly [string, string][] = [
  ['today', 'Today'],
  ['yesterday', 'Yesterday'],
  ['-7d', 'Last 7 days'],
  ['-30d', 'Last 30 days'],
];

const pick = (items: FilterMenu): string | undefined => items.find((i, n) => n > 0 && i.checked)?.label;

/** The facets, for the kinds the list reads, the kind in force, and who the reader is. */
export function facetsOf(o: { readonly kinds: readonly KindRow[]; readonly current?: KindRow | undefined; readonly query: string | undefined; readonly counts: FacetCounts; readonly who?: Who | undefined; readonly me: string; readonly href: (query: string) => string }): Facet[] {
  const q = o.query;
  const to = (fields: readonly string[], put?: string): string => o.href(withClause(q, fields, put));
  const titled = (key: string): string => o.counts.titles?.[key] ?? key;
  const types = placeMenu('type', 'Any type', 'No type', o.counts.types, q, to, typeSaid);
  const plans = placeMenu('plan', 'Any plan', 'In no plan', o.counts.plans, q, to, titled);
  const epics = placeMenu('epic', 'Any epic', 'In no epic', o.counts.epics, q, to, titled);
  const owners = placeMenu('owner', 'Anyone', 'No owner', o.counts.owners, q, to, (v) => (v === o.me ? 'You' : v.startsWith('team:') ? v.slice(5) : nameOf(v)), (v) => (v === o.me ? 'me' : v));
  const kinds: FilterMenu = [
    { label: 'Any kind', href: to(['kind']), checked: !o.current },
    ...o.kinds
      .filter((k) => o.counts.kinds[k.address])
      .map((k) => ({ k, word: kindWords(k.name, jobOf(k.definition)).many }))
      .sort((a, b) => (o.counts.kinds[b.k.address] ?? 0) - (o.counts.kinds[a.k.address] ?? 0))
      .map(({ k, word }) => ({ label: word, n: o.counts.kinds[k.address] ?? 0, href: to(['kind'], `kind: ${k.address}`), checked: o.current?.id === k.id })),
  ];
  const asker = valueOf(q, 'asker');
  const askers: FilterMenu = [
    { label: 'Anyone', href: to(['asker']), checked: !asker },
    ...Object.entries(o.counts.askers)
      .filter(([a]) => a !== 'nobody')
      .sort((a, b) => b[1] - a[1])
      .map(([a, c]) => ({ label: a === o.me ? 'You' : nameOf(a), n: c, href: to(['asker'], `asker: ${a === o.me ? 'me' : a}`), checked: asker === a || (asker === 'me' && a === o.me), lead: { kind: 'person' as const, who: a } })),
  ];
  const state = valueOf(q, 'state');
  const cls = valueOf(q, 'class');
  const states: FilterMenu = o.current
    ? [{ label: 'Any state', href: to(['state', 'class']), checked: !state && !cls }, ...o.current.definition.states.map((s) => ({ label: s.text, n: o.counts.states[s.id] ?? 0, href: to(['state', 'class'], `state: ${s.id}`), checked: state === s.id, lead: { kind: 'ring' as const, cls: s.class } }))]
    : [{ label: 'Any state', href: to(['state', 'class']), checked: !state && !cls }, ...CLASS_TEXT.map(([c, text]) => ({ label: text, n: o.counts.states[c] ?? 0, href: to(['state', 'class'], `class: ${c}`), checked: cls === c, lead: { kind: 'ring' as const, cls: c } }))];
  const holder = o.who ? whoMenus(o.who, q, o.href).holder : undefined;
  const created = valueOf(q, 'created');
  const days: FilterMenu = [{ label: 'Any day', href: to(['created']), checked: !created }, ...CREATED.map(([v, text]) => ({ label: text, href: to(['created'], `created: ${v}`), checked: created === v }))];
  const facet = (label: string, icon: IconName, items: FilterMenu | undefined): Facet[] => {
    if (!items || items.length < 2) return [];
    const on = pick(items);
    return [{ label, icon, ...(on ? { on } : {}), items }];
  };
  return [...facet('Type', 'type', types), ...facet('Plan', 'path', plans), ...facet('Epic', 'flag', epics), ...facet('Owner', 'user', owners), ...facet('Kind', 'layers', kinds), ...facet('Filed by', 'user', askers), ...facet('State', 'check', states), ...facet('Working on it', 'bee', holder), ...facet('Created', 'calendar', days)];
}
