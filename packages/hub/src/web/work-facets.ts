/**
 * The Work tab's facets (VAN-5073): Kind, Filed by, State, Working on it, and
 * Created, each a menu whose every choice writes one clause of the query and
 * keeps the rest, so the query stays the one thing that says what the list
 * holds. A facet never makes a second row of chips: what it picked shows
 * in the query bar. Each choice says how many of the space's items it
 * holds. Pure.
 */
import type { IconName } from './icons.ts';
import type { KindRow } from '../tracking/kinds.ts';
import { jobOf } from '../tracking/kinds.ts';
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
  return [...facet('Kind', 'layers', kinds), ...facet('Filed by', 'user', askers), ...facet('State', 'check', states), ...facet('Working on it', 'bot', holder), ...facet('Created', 'calendar', days)];
}
