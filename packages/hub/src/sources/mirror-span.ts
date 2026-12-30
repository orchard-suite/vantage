/**
 * What a board that spans projects needs of the other mirrors of its site
 * (VAN-3052, VAN-3101). A Jira board belongs to no project: its filter may
 * show several, and each is a space of its own here, with its own types,
 * states, people, and labels. So every mirror keeps, on each read of its
 * setup, how a filter reads against each of its types (`places`), and a
 * board's filter is translated once for each mirrored project it reaches,
 * by that project's own terms. A filter also names people by account and
 * parents by key; `whomAndWhat` finds the ones the hub holds.
 */
import type { SetupBoard, TrackerSetup } from '@vantage/connectors';
import { trackerAddress } from '../auth/people.ts';
import type { Db } from '../db/db.ts';
import { parseMapping } from '../tracking/import-map.ts';
import { namedIn, type JqlPlace } from './jql.ts';
import { SITE_ITEMS, siteOf } from './mirror-links.ts';
import type { MirrorRow } from './mirror.ts';
import type { Workflow } from './mirror-workflow.ts';

/** How a filter reads against one type of a mirror, as the mirror keeps it for the others: never its people, whom its mapping names. */
export interface KeptPlace {
  readonly kind: string;
  /** The project's other names in a filter: its id and its name. */
  readonly alias: readonly string[];
  /** A status by its id on the site, to the state it maps to. */
  readonly stateOf: Readonly<Record<string, string>>;
  /** A status by its name, in lower case, to the state it maps to. */
  readonly states: Readonly<Record<string, string>>;
  readonly categories: Readonly<Record<string, readonly string[]>>;
  readonly labels: Readonly<Record<string, { readonly label: string; readonly values?: Readonly<Record<string, string>> | undefined }>>;
}

/** One type of a mirror as a board's filter is read against it. */
export interface SpanPlace {
  readonly kind: string;
  readonly stateOf: ReadonlyMap<string, string>;
  readonly at: JqlPlace;
}

/** Another project of the site that a mirror here holds; none of its types when its workflow is not read yet. */
export interface Sibling {
  readonly project: string;
  readonly names: ReadonlySet<string>;
  readonly places: readonly SpanPlace[];
}

export function placeKept(setup: TrackerSetup, kind: string, w: Pick<Workflow, 'stateOf'>, labels: NonNullable<JqlPlace['labels']>): KeptPlace {
  const held = setup.statuses.filter((s) => w.stateOf.has(s.id));
  const categories: Record<string, string[]> = { 'not-started': [], 'in-progress': [], done: [] };
  for (const s of held) categories[s.class]!.push(w.stateOf.get(s.id)!);
  return {
    kind,
    alias: setup.dashboards ? [setup.dashboards.project.id, setup.dashboards.project.name] : [],
    stateOf: Object.fromEntries(held.map((s) => [s.id, w.stateOf.get(s.id)!])),
    states: Object.fromEntries(held.map((s) => [s.name.toLowerCase(), w.stateOf.get(s.id)!])),
    categories,
    labels: Object.fromEntries(labels),
  };
}

/** What a filter names that the hub looks up: people by account, and parents by key. */
export interface Named {
  readonly people: Readonly<Record<string, string>>;
  readonly parents: ReadonlyMap<string, string>;
}

/** The people and the parents the boards' filters name, as the hub holds them: a person by their email, or by the account a ticket named them with, and a parent as the item any mirror of the site made of it. */
export async function whomAndWhat(db: Db, m: MirrorRow, boards: readonly SetupBoard[]): Promise<Named> {
  const named = boards.flatMap((b) => (b.filter ? [namedIn(b.filter)] : []));
  const keys = [...new Set(named.flatMap((n) => n.keys))];
  const accounts = new Map([...new Set(named.flatMap((n) => n.words))].flatMap((w) => [[trackerAddress(m.site, w), w] as const]).filter((x): x is readonly [string, string] => x[0] !== undefined));
  const held = accounts.size
    ? await db.query<{ address: string; email: string | null }>('select a.address, u.email from person_addresses a join users u on u.id = a.user_id where a.org_id = $1 and a.address = any($2::text[])', [m.org_id, [...accounts.keys()]])
    : [];
  const parents = keys.length ? await db.query<{ ref: string; key: string }>(`select s.ref, i.key from ${SITE_ITEMS} s join items i on i.id = s.id where s.ref = any($4::text[]) order by s.workspace_id desc`, [...siteOf(m), keys]) : [];
  return { people: Object.fromEntries(held.map((h) => [accounts.get(h.address)!, h.email ?? h.address])), parents: new Map(parents.map((x) => [x.ref.toUpperCase(), x.key])) };
}

/** A kept place with the people and the parents to read a filter by. The mapping's own word on a person stands, its leaving them out included. */
export function placeAt(project: string, k: KeptPlace, people: JqlPlace['people'], named: Named): SpanPlace {
  return {
    kind: k.kind,
    stateOf: new Map(Object.entries(k.stateOf)),
    at: { project, alias: k.alias, states: new Map(Object.entries(k.states)), categories: new Map(Object.entries(k.categories)), people: { ...named.people, ...people }, parents: named.parents, labels: new Map(Object.entries(k.labels)) },
  };
}

/** The other projects of the mirror's site that a mirror here holds, a live one before one its team cut over. */
export async function siblingsOf(db: Db, m: MirrorRow, named: Named): Promise<Sibling[]> {
  const rows = await db.query<Pick<MirrorRow, 'project' | 'mapping' | 'setup'>>(
    `select s.project, s.mapping, s.setup from workspace_mirrors s join workspaces w on w.id = s.workspace_id
      where s.org_id = $1 and s.tracker = $2 and s.site = $3 and s.workspace_id <> $4 and lower(s.project) <> lower($5) and s.kind_id is not null and w.disabled_at is null
      order by s.live desc, s.project, s.workspace_id`,
    [...siteOf(m), m.workspace_id, m.project],
  );
  const out = new Map<string, Sibling>();
  for (const r of rows) {
    const key = r.project.toLowerCase();
    if (out.has(key)) continue;
    const kept = r.setup?.places ?? [];
    const { people } = parseMapping(r.mapping);
    out.set(key, { project: r.project, names: new Set([key, ...kept.flatMap((k) => k.alias.map((a) => a.toLowerCase()))]), places: kept.map((k) => placeAt(r.project, k, people, named)) });
  }
  return [...out.values()];
}
