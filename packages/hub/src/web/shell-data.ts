/**
 * What the frame needs about the reader beyond their name (VAN-5017), read
 * once per page request: their preferences, the scope tree their spaces sit
 * in, and each space they may open with its kinds of work and its
 * registries, so the Spaces panel draws the tree and the open space's
 * lines, and create offers every place the reader may file in.
 */
import type { LabelType } from '../../../model/src/schema-labels.ts';
import { typeWord } from '../tracking/kind-words.ts';
import { typeTitle } from '../tracking/request-types.ts';
import { everyoneArea, personalArea, spaceArea } from '../areas/area.ts';
import { areaDefinitions, type AreaDefinition, type AreaKind } from '../areas/definitions.ts';
import { spaceName } from './library.ts';
import { railBadges, type DeskCount, type RailBadges } from './rail-badges.ts';
import { countsIn, kindCounts } from '../models/kind-counts.ts';
import { reached } from '../models/model.ts';
import { ownWrite } from '../desk/held.ts';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { beyondWorkspaces, memberWorkspaces, type AccessibleWorkspace } from '../authz.ts';
import { jobCounts } from '../jobs/install.ts';
import { stakeSpaces } from '../filers.ts';
import { scopeSetting } from '../scopes/setting.ts';
import { listScopes } from '../scopes/repo.ts';
import { jobOf, kindsIn, rootOf } from '../tracking/kinds.ts';
import { startersOf } from '../tracking/standing.ts';
import { agentLabels } from '../auth/agents.ts';
import { startersFor } from '../tracking/stamp.ts';
import type { BaseKind } from '@vantage/model';
import { isGoal } from '../tracking/goal.ts';
import { listRegistries } from '../decisions/read.ts';
import { keepsJournal } from '../journal/text.ts';
import { dayOf } from '../day.ts';
import { readPrefs } from '../prefs/repo.ts';
import { pagePrefs, type PagePrefs } from '../prefs/model.ts';
import { factsOf } from '../widgets/applies.ts';
import { peopleIn } from '../people/builders.ts';
import { everyoneCount, keepsPeople, orgSpace } from '../people/list.ts';
import { recentThings } from './recent.ts';
import type { RecentThing } from './recent-model.ts';
import type { Facts } from '../widgets/needs.ts';
import { emptyFor } from '../widgets/empty-settings.ts';
import type { EmptySpot, EmptyWords } from '../widgets/empty.ts';
import type { DocumentForm } from '../documents/form.ts';
import { SHIPPED_HREF } from '../guide/book.ts';
import { SHIPPED_KEY, shippedGuide } from '../guide/shipped.ts';
import { bindingKey } from '../standards/model.ts';

/**
 * The counts every page shows for a space, from one place so they always
 * agree: the items of each kind the reader may see (every state, as the
 * boards count them), the records each registry holds, and the newest
 * published edition of each standard.
 */
export interface SpaceCounts {
  readonly items: Readonly<Record<string, number>>;
  readonly records: ReadonlyMap<string, number>;
  readonly editions: ReadonlyMap<string, number>;
}

/** Each kind's items in these spaces, counted from the items: only when a reader's own write outran the kept counts. */
async function countsNow(ctx: AppContext, spaces: readonly string[]): Promise<Map<string, number>> {
  if (!spaces.length) return new Map();
  const rows = await ctx.dbRead.query<{ id: string; n: number }>('select kind_id as id, count(*)::int as n from items where workspace_id = any($1::text[]) group by kind_id', [[...spaces]]);
  return new Map(rows.map((r) => [r.id, Number(r.n)]));
}

export async function spaceCounts(ctx: AppContext, p: Principal, kinds: readonly { readonly id: string; readonly address: string; readonly workspace_id: string }[], registryIds: readonly string[]): Promise<SpaceCounts> {
  // A kind's items live in its space, and the reader reads every item of a space they are a member of, so each kind's
  // count is every item of it there, as the worker keeps it (VAN-3123); after the reader's own write, once it reaches it.
  const prefixOf = new Map(kinds.map((k) => [k.id, k.address]));
  const spaces = [...new Set(kinds.map((k) => k.workspace_id))];
  // A wait that runs out counts the reader's spaces from the items once, so they still see their write.
  const kept = await reached(ctx.db, kindCounts.name, await ownWrite(ctx, p));
  const byKind = kept ? countsIn(ctx.db, spaces) : countsNow(ctx, spaces);
  const [items, records, editions] = await Promise.all([
    byKind.then((counted) => Object.fromEntries([...counted].flatMap(([id, n]) => (prefixOf.has(id) ? [[prefixOf.get(id)!, n]] : [])))),
    registryIds.length ? ctx.dbRead.query<{ id: string; n: number }>('select registry_id as id, count(*)::int as n from decisions where registry_id = any($1::text[]) group by registry_id', [[...registryIds]]) : Promise.resolve([]),
    ctx.dbRead.query<{ scope: string; v: number }>("select scope, max(version)::int as v from standard_editions where org_id = $1 and state = 'published' group by scope", [p.orgId]),
  ]);
  return { items, records: new Map(records.map((r) => [r.id, Number(r.n)])), editions: new Map(editions.map((e) => [e.scope, Number(e.v)])) };
}

export interface ShellScope {
  readonly id: string;
  readonly name: string;
  /** The estate's word for the level: organization, department, team, program. */
  readonly kind: string;
  readonly parent?: string;
}

/** A field a new item of a kind is never made without. */
export interface MustField {
  readonly name: string;
  readonly title: string;
  readonly type: LabelType;
  readonly choices?: readonly string[];
}

export interface ShellSpace {
  readonly slug: string;
  /** The scope it belongs to and the program it serves; either may be absent. */
  readonly scope?: string;
  readonly program?: string;
  /** Its kinds, by address and name, with how many items of each the reader may see, the job a kind does when the space keeps one kind for it (VAN-3103), and `goal` for a kind built on the shipped goal (VAN-3085), which the panel shows as Goals, not as a board. */
  readonly kinds: readonly { readonly address: string; readonly name: string; readonly count: number; readonly job?: BaseKind; readonly goal: boolean; /** It takes no new item, so New leaves it out. */ readonly closed?: true; /** Built on the shipped roadmap item: its outcomes draw on the space's Orchestrate page (VAN-3126), not as a board. */ readonly roadmap?: true; /** Built on the shipped task: a task list (VAN-0007), which create offers first. */ readonly task?: true; /** The types a new one picks from, where its kind requires a type (VAN-3211) or takes types of request (VAN-3155): each by name, as people read it, and whether its form asks more. */ readonly types?: readonly { readonly name: string; readonly text: string; readonly asks?: true }[]; /** The other fields its kind requires, which create asks for (VAN-3175 point 5). */ readonly must?: readonly MustField[]; /** The agent that starts on one handed to agents (VAN-5043): its id and name; absent where no delegation covers the kind. */ readonly starts?: { readonly agent: string; readonly name: string } }[];
  /** Its decision registries, by prefix and name, with how many records each holds and the categories a record is filed under. */
  readonly registries: readonly { readonly prefix: string; readonly name: string; readonly count: number; readonly categories: readonly { readonly digit: number; readonly name: string }[] }[];
  /** The newest published edition of the standard that binds it, by number; absent while none is published. */
  readonly standard?: number;
  /** The reader may write here: file items, records, and documents. */
  readonly author: boolean;
  /** It keeps a journal (a personal space, or a team space that turned one on). */
  readonly journal: boolean;
  /** Its journal has a page for the hub's today. */
  readonly today?: true;
  /** The reader owns it: their personal space, or a team space they hold. */
  readonly own: boolean;
  /** A person's own space, not a team's. */
  readonly personal: boolean;
  /** The restricted area inside a person's space (VAN-2025): it shows only under its person's own space. */
  readonly area: boolean;
  /** An area of a team's or a program's space (VAN-2033, VAN-2037): the slug of its space, and its name there, such as Legal. */
  readonly within?: { readonly space: string; readonly name: string; /** The kinds it holds, one of which a new thing written into it names (VAN-2040); none for the Everyone area, which asks no kind. */ readonly holds?: readonly AreaKind[] };
  /** A live mirror of another tracker (VAN-3076). */
  readonly mirror: boolean;
  /** The jobs the reader sees here and how many are on (VAN-3112); absent while none is installed. */
  readonly jobs?: { readonly installed: number; readonly on: number };
  /** The reader was granted it by name, or owns, asked, or is named on an item here; read only for mirrors, which start hidden without it (VAN-5017). */
  readonly held: boolean;
  /** How many people run or work in it lately, or how many are here, for the organization's own space (VAN-5102); absent under two. */
  readonly people?: number;
  /** The plans it marks as starters (VAN-0007), which create lists where people add work. */
  readonly starters?: readonly { readonly key: string; readonly title: string }[];
}

/** A document the reader starred, for Starred in the Spaces panel: one star for any kind of thing. */
export interface ShellStar {
  readonly name: string;
  readonly href: string;
  readonly form: DocumentForm;
  /** The name of the space that holds it; Vantage's own guide is in the Library. */
  readonly space: string;
}

export interface ShellNav {
  readonly prefs: PagePrefs;
  /** The documents the reader starred, newest star first. */
  readonly starred: readonly ShellStar[];
  /** The scopes above the reader's spaces, parents first. */
  readonly scopes: readonly ShellScope[];
  /** Every space the panel lists, by slug: the reader's own and those estate reach opens beyond them (VAN-3203). */
  readonly spaces: Readonly<Record<string, ShellSpace>>;
  /** The spaces the reader is a stakeholder of and nothing more (VAN-3155), which the panel lists apart; absent when there are none. */
  readonly stakes?: readonly { readonly slug: string; readonly name: string }[];
  /** The rail's badges: what waits on the reader, and their agents at work (rail-badges.ts). */
  readonly badges: RailBadges;
  /** What applies to the reader yet, which the rail and each widget judge their need by (VAN-5066 point 2). */
  readonly facts: Facts;
  /** What each empty spot says, as this estate says it (VAN-5066 point 1). */
  readonly empty: Readonly<Record<EmptySpot, EmptyWords>>;
  /** What the reader opened last, newest first (VAN-5075 point 4). */
  readonly recent: readonly RecentThing[];
}

/** The scopes on the way from the root to any of `ids`, parents first; every other scope is left out. */
export function scopesAbove(all: readonly ShellScope[], ids: Iterable<string>): ShellScope[] {
  const byId = new Map(all.map((s) => [s.id, s]));
  const keep = new Set<string>();
  for (const id of ids) {
    for (let at = byId.get(id); at && !keep.has(at.id); at = at.parent !== undefined ? byId.get(at.parent) : undefined) keep.add(at.id);
  }
  return all.filter((s) => keep.has(s.id));
}

/** The scopes the reader's spaces sit under, and the programs they serve, parents first: the tree as this reader sees it. */
export async function readerScopes(ctx: AppContext, orgId: string, workspaces: readonly AccessibleWorkspace[]): Promise<ShellScope[]> {
  const setting = await scopeSetting(ctx.dbRead, orgId);
  const all = (await listScopes(ctx.dbRead, orgId, setting.source)).map((s) => ({ id: s.id, name: s.name, kind: s.kind, ...(s.parent !== undefined ? { parent: s.parent } : {}) }));
  return scopesAbove(all, workspaces.flatMap((w) => [w.scope, w.program]).filter((x): x is string => x !== null));
}

function spaceOf(w: AccessibleWorkspace, userId: string, slugOf: ReadonlyMap<string, string>, kinds: ShellSpace['kinds'], registries: ShellSpace['registries'], standard: number | undefined, held: boolean, jobs: ShellSpace['jobs'], starters: ShellSpace['starters'], defs: readonly AreaDefinition[], today: boolean, people: number): ShellSpace {
  return {
    slug: w.slug,
    ...(today ? { today: true as const } : {}),
    ...(starters ? { starters } : {}),
    ...(jobs ? { jobs } : {}),
    ...(people > 1 ? { people } : {}),
    ...(standard !== undefined ? { standard } : {}),
    ...(w.scope !== null ? { scope: w.scope } : {}),
    ...(w.program !== null ? { program: w.program } : {}),
    kinds,
    registries,
    author: w.role === 'author',
    journal: keepsJournal(w),
    own: w.owner_user_id === userId,
    personal: w.kind === 'personal',
    area: personalArea(w),
    ...(spaceArea(w) && w.area_of && w.area_name && slugOf.has(w.area_of) ? { within: { space: slugOf.get(w.area_of)!, name: w.area_name, ...(everyoneArea(w) ? {} : { holds: defs.find((d) => d.name.toLowerCase() === w.area_name!.toLowerCase())?.holds ?? [] }) } } : {}),
    mirror: w.mirror_live,
    held,
  };
}

/** The reader's frame model. A caller with no person behind it (a connector) gets the empty one. desk is the Desk's counts when the page read it already. */
export async function shellNav(ctx: AppContext, p: Principal, desk?: DeskCount): Promise<ShellNav> {
  const [workspaces, beyond] = await Promise.all([memberWorkspaces(ctx.db, p), beyondWorkspaces(ctx.db, p)]);
  // The spaces estate reach opens beyond the reader's own (VAN-3203) draw in the panel too, so their lines and scopes come along; nothing of the reader's own reads them.
  const listed = [...workspaces, ...beyond];
  const read = readPrefs(ctx.dbRead, p.userId);
  const [scopes, prefs, kinds, registries, starred, badges, facts, empty, defs, recent, jobs, written, stakes] = await Promise.all([
    readerScopes(ctx, p.orgId, listed),
    read,
    kindsIn(ctx.dbRead, p.orgId, listed.map((w) => w.id)),
    listRegistries(ctx, p),
    starredThings(ctx, p, workspaces),
    read.then((pr) => railBadges(ctx, p, pr['badge.counts'], desk)),
    factsOf(ctx, p),
    emptyFor(ctx.dbRead, p.orgId),
    listed.some(spaceArea) ? areaDefinitions(ctx.dbRead, p.orgId) : [],
    recentThings(ctx, p.userId, workspaces, !p.viewAs),
    jobCounts(ctx.dbRead, p.orgId, p.userId, workspaces.map((w) => w.id)),
    writtenToday(ctx, workspaces.filter(keepsJournal)),
    stakeSpaces(ctx.dbRead, p, listed.map((w) => w.id)),
  ]);
  const authored = new Set(workspaces.filter((w) => w.role === 'author').map((w) => w.id));
  const org = orgSpace(listed, scopes);
  const [held, starters, starts, counts, folk, everyone] = await Promise.all([
    heldIn(ctx, p, workspaces.filter((w) => w.mirror_live).map((w) => w.id)),
    startersFor(ctx.dbRead, workspaces.filter((w) => w.role === 'author')),
    startersOf(ctx.dbRead, p.orgId, kinds.filter((k) => authored.has(k.workspace_id))),
    spaceCounts(ctx, p, kinds, registries.map((r) => r.id)),
    peopleIn(ctx.dbRead, listed.filter((w) => keepsPeople(w) && w !== org).map((w) => w.id)),
    org ? everyoneCount(ctx.dbRead, p.orgId) : 0,
  ]);
  const startNames = await agentLabels(ctx.dbRead, [...starts.values()]);
  const ids = new Set(scopes.map((s) => s.id));
  const slugOf = new Map(listed.map((w) => [w.id, w.slug]));
  const spaces = Object.fromEntries(
    listed.map((w) => [
      w.slug,
      spaceOf(
        w,
        p.userId,
        slugOf,
        // An orders list from before the go keeps its history and is no longer listed (VAN-3211).
        kinds.filter((k) => k.workspace_id === w.id && rootOf(k.definition) !== 'order').map((k) => {
          const job = jobOf(k.definition);
          const agent = starts.get(k.id);
          const types = k.definition.types?.map((t) => ({ name: t.name, text: typeTitle(t), ...(t.asks.length ? { asks: true as const } : {}) })) ?? k.definition.labels.find((l) => l.name === 'type' && l.required)?.choices?.map((name) => ({ name, text: typeWord(name) }));
          const must = k.definition.labels.filter((l) => l.required && l.name !== 'horizon' && !(types && l.name === 'type')).map((l) => ({ name: l.name, title: l.title ?? l.name.charAt(0).toUpperCase() + l.name.slice(1), type: l.type, ...(l.choices ? { choices: l.choices } : {}) }));
          return { ...(types ? { types } : {}), ...(must.length ? { must } : {}), ...(agent ? { starts: { agent, name: startNames.get(agent) ?? 'an agent' } } : {}), address: k.address, name: k.name, ...(k.definition.closed ? { closed: true as const } : {}), count: counts.items[k.address] ?? 0, goal: isGoal(k.definition), ...(job ? { job } : {}), ...(rootOf(k.definition) === 'task' ? { task: true as const } : {}), ...(rootOf(k.definition) === 'roadmap-item' ? { roadmap: true as const } : {}) };
        }),
        registries.filter((r) => r.workspaceId === w.id).map((r) => ({ prefix: r.prefix, name: r.name, count: counts.records.get(r.id) ?? 0, categories: r.categories.map((c) => ({ digit: c.digit, name: c.name })) })),
        counts.editions.get(bindingKey(w.scope !== null && ids.has(w.scope) ? w.scope : '', w.program !== null && ids.has(w.program) ? w.program : null)),
        held.has(w.id),
        jobs.get(w.id),
        starters.get(w.id),
        defs,
        written.has(w.id),
        w === org ? everyone : (folk.get(w.id) ?? 0),
      ),
    ]),
  );
  return { prefs: pagePrefs(prefs), starred, scopes, spaces, ...(stakes.length ? { stakes } : {}), badges, facts, empty, recent };
}

/** The journals among `spaces` that have a page for the hub's today. */
async function writtenToday(ctx: AppContext, spaces: readonly AccessibleWorkspace[]): Promise<Set<string>> {
  if (!spaces.length) return new Set();
  const rows = await ctx.dbRead.query<{ id: string }>('select workspace_id as id from journal_days where workspace_id = any($1::text[]) and day = $2 and size > 0', [spaces.map((w) => w.id), dayOf()]);
  return new Set(rows.map((r) => r.id));
}

/** The workspaces among `ids` the reader was granted by name, or where they own, hold, ask, or are delegated an item. */
async function heldIn(ctx: AppContext, p: Principal, ids: readonly string[]): Promise<Set<string>> {
  if (!ids.length) return new Set();
  const rows = await ctx.dbRead.query<{ id: string }>(
    // A grant by name is someone choosing this person for the space; a team's or the organization's grant is not.
    // item_named holds every person an item names: its owner, asker, delegate, and holders.
    `select g.workspace_id as id from grants g where g.org_id = $1 and g.subject_kind = 'user' and g.subject_id = $2 and g.workspace_id = any($3::text[])
     union
     select i.workspace_id as id from item_named n join items i on i.id = n.item_id where n.subject_kind = 'user' and n.subject_id = $2 and i.org_id = $1 and i.workspace_id = any($3::text[])`,
    [p.orgId, p.userId, [...ids]],
  );
  return new Set(rows.map((r) => r.id));
}

/** At most this many starred documents ride in the panel; the Library's Starred holds every one. */
export const STARRED_IN_PANEL = 12;

/** What the reader starred, newest star first: documents in spaces they may open, and Vantage's own guide, whose star is kept with their place in it. */
async function starredThings(ctx: AppContext, p: Principal, workspaces: readonly AccessibleWorkspace[]): Promise<ShellStar[]> {
  const names = new Map(workspaces.map((w) => [w.id, spaceName(w, p.userId)]));
  const rows = await ctx.dbRead.query<{ name: string | null; slug: string; wslug: string; wid: string; form: DocumentForm | null }>(
    `select d.name, d.slug, w.slug as wslug, w.id as wid, d.form, s.created_at as at from stars s join documents d on d.id = s.document_id join workspaces w on w.id = d.workspace_id
      where s.user_id = $1 and d.workspace_id = any($2::text[])
     union all
     select null, null, null, null, 'guide', starred_at from guide_readers where org_id = $4 and user_id = $1 and guide = $5 and starred_at is not null
     order by at desc, name limit $3`,
    [p.userId, workspaces.map((w) => w.id), STARRED_IN_PANEL, p.orgId, SHIPPED_KEY],
  );
  return rows.map((r) =>
    r.name === null
      ? { name: shippedGuide().name, href: SHIPPED_HREF, form: 'guide', space: 'Library' }
      : { name: r.name, href: `/w/${encodeURIComponent(r.wslug)}/${encodeURIComponent(r.slug)}`, form: r.form ?? 'diagram', space: names.get(r.wid) ?? r.wslug },
  );
}
