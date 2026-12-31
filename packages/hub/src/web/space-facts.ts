/**
 * What a space's widgets show (VAN-5017, VAN-5059 point 12): its health
 * and story, its next moves, its two weeks in numbers, its work by class,
 * its goals against their pace, its lineup, its started work, what was decided,
 * the scopes under it, the agents on it since last night, and its library.
 * One read for a page, however many of its widgets the page holds: the
 * program read of the scope it serves (VAN-0003), and room.ts and
 * overview.ts for the space's own parts.
 */
import { startedView, type StartedView } from './started-model.ts';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import type { AccessibleWorkspace } from '../authz.ts';
import type { GoalsView } from '../tracking/goals-view.ts';
import { goalsWorkspace } from '../tracking/goals-view.ts';
import type { DocumentForm } from '../documents/form-words.ts';
import type { KindRow } from '../tracking/kinds.ts';
import type { Registry } from '../decisions/types.ts';
import type { WorkspaceScope } from '../scopes/outline.ts';
import { kindsIn } from '../tracking/kinds.ts';
import { listRegistries, recordUrl } from '../decisions/read.ts';
import { workspaceScope } from '../scopes/outline.ts';
import { mirrorView, type MirrorView } from '../workspace-mirror.ts';
import { isGoal } from '../tracking/goal.ts';
import { homeDocuments, type HomeDocument } from './home-data.ts';
import { isWorkspaceOwner } from '../authz.ts';
import type { ProgramFacts, RoadmapHorizon } from '../program/facts.ts';
import type { Grade } from '../program/rollup.ts';
import { programRead } from '../program/thing.ts';
import type { ProgramView } from '../program/card.ts';
import { bindingKey } from '../standards/model.ts';
import { headline, spaceMoves, whyChips, type SpaceMoves } from './space-moves.ts';
import { firstMoves, movesIn, nextYearHeld, roomGoalsOf, type FirstMove, type MovesBasics } from './space-moves-read.ts';
import { linesUpOf, programFactsOf } from '../program/facts.ts';
import { pressIn } from '../tracking/start-asks.ts';
import { keepsBelow } from '../tracking/owner.ts';
import { requireWorkspaceById } from '../authz.ts';
import { HttpError } from '../http.ts';
import { plural } from './library-model.ts';
import type { CoverageShown } from '../estate/measure.ts';
import { dayOf } from '../day.ts';
import { maybe } from '../db/db.ts';
import { paceGoals, statusOf, UNDER_SHOWN, underTitle, type OverviewHealth } from './overview.ts';
import type { TodayGoals } from './today-model.ts';
import { roomModel, type RoomModel } from './room.ts';
import { holdsItems, spaceHolds } from '../dashboards/write.ts';
import { mirrorCounts, spacePulse, type SpacePulse } from './space-pulse.ts';
import { trackerName } from '../tracking/mirrored.ts';
import { spaces as heldSpaces } from '../shared/facts.ts';
import { itemHref } from './item-href.ts';
import type { OwnerHours } from '@vantage/layout';
import { capacityOf } from '../steering/capacity.ts';
import { spaceSprints, type SprintLineup, type SprintLines } from './sprint-lines.ts';

/** A record the space lists as decided this week. */
export interface RoomRecord {
  readonly ref: string;
  readonly title: string;
  readonly status: 'proposed' | 'accepted' | 'superseded' | 'deprecated' | 'declined';
  /** The day it was decided, or last changed. */
  readonly on: string;
  readonly href: string;
}

export interface RoomDoc {
  readonly slug: string;
  readonly name: string;
  readonly form: DocumentForm;
}

/** Which space a widget shows, and its page. */
export interface SpaceRef {
  readonly slug: string;
  readonly name: string;
  readonly href: string;
}

/** A scope under the one it serves, graded as its program read grades it; one with nothing tracked is not graded, and one with no space says so. One shown with a space of its own names that space's first move, and opens its Overview. */
export interface UnderRow {
  readonly name: string;
  readonly kind?: string;
  readonly grade: Grade;
  readonly quiet?: 'not graded' | 'no space';
  readonly why?: string;
  readonly next?: FirstMove;
  readonly href: string;
}


/** Work on its lineup that other spaces hold, for a space whose own work runs in another tracker. */
export interface BuiltElsewhere {
  readonly rows: readonly { readonly key: string; readonly title: string; readonly state: string; readonly href: string }[];
  /** The spaces that hold them, by name. */
  readonly spaces: readonly string[];
}

export interface SpaceFacts {
  readonly room: Omit<RoomModel, 'decided' | 'ruling' | 'latest'> & { readonly decided: readonly RoomRecord[]; readonly ruling: readonly RoomRecord[]; readonly latest: readonly RoomRecord[] };
  /** What to do first, then each lane of moves, and the ways to start something new. */
  readonly moves: SpaceMoves;
  readonly pulse: SpacePulse;
  /** Its lineup by horizon, from the program read; absent when it serves no scope. */
  readonly lineup?: readonly RoadmapHorizon[];
  /** Its running sprints, one line each, under how it is going (VAN-3211). */
  readonly sprints?: SprintLines;
  /** Its lineup from its sprints: Now the running one's work, Next the first draft's, Later the backlog; absent while it has no open sprint. */
  readonly sprintLineup?: SprintLineup;
  /** Each owner with stated hours that holds this space's now work, and how it stands against them (VAN-3050). */
  readonly capacity?: readonly OwnerHours[];
  /** Its lineup's work in other spaces, when its own runs in another tracker. */
  readonly elsewhere?: BuiltElsewhere;
  /** The scopes directly under it, worst first, and where the program read lists them all. */
  readonly under?: { readonly rows: readonly UnderRow[]; readonly href: string };
  /** How many records it keeps, the edition of the standard that binds it, and how much of its estate is documented, fresh, and owned (VAN-0004). */
  readonly library: { readonly records: number; readonly standard?: number; readonly coverage?: CoverageShown };
  /** The year's goals, when the space keeps a goal kind or is a personal space (VAN-3085, VAN-3108). */
  readonly goals?: GoalsView;
  /** Those goals against the year's pace, the furthest behind first. */
  readonly pace?: TodayGoals;
  /** How it is going: the owner's word and story, or the hub's draft. */
  readonly health: OverviewHealth;
  /** Its newest documents, and how many it holds. */
  readonly docs: readonly RoomDoc[];
  readonly docsTotal: number;
  /** It holds a kind of work, so it has boards. */
  readonly hasWork: boolean;
  /** The work started in it (VAN-3211). */
  readonly started: StartedView;
}

/** What a space holds, read before its facts: its page's head and its first run need only these. */
export interface SpaceBasics {
  readonly kinds: readonly KindRow[];
  readonly registries: readonly Registry[];
  readonly scope?: WorkspaceScope;
  readonly program?: WorkspaceScope;
  readonly source: MirrorView;
  readonly documents: readonly HomeDocument[];
  /** It holds work of its own, not only a kind for it, or goals. */
  readonly holdsItems: boolean;
}

/** How many documents the space lists. */
export const DOCS_SHOWN = 6;

export async function spaceBasics(ctx: AppContext, p: Principal, ws: AccessibleWorkspace): Promise<SpaceBasics> {
  const [[kinds, items], registries, scope, program, source, documents] = await Promise.all([kindsIn(ctx.db, p.orgId, [ws.id]).then(async (k) => [k, await holdsItems(ctx, ws, k)] as const), listRegistries(ctx, p, ws.slug), workspaceScope(ctx, p.orgId, ws.scope), workspaceScope(ctx, p.orgId, ws.program), mirrorView(ctx, ws), homeDocuments(ctx.dbRead, [ws], p)]);
  return { kinds, registries, ...(scope ? { scope } : {}), ...(program ? { program } : {}), source, documents, holdsItems: items };
}

export async function spaceFacts(ctx: AppContext, p: Principal, ws: AccessibleWorkspace, visiting: boolean, b: SpaceBasics): Promise<SpaceFacts> {
  const { kinds, registries, scope, program } = b;
  const docs = b.documents.filter((d) => d.form !== 'kind' && !d.aside);
  // Goals are not work (VAN-3085): the space counts only work, and shows the year's goals on their own; a personal one shows its owner's goals from every workspace (VAN-3108).
  const work = kinds.filter((k) => !isGoal(k.definition));
  const keepsGoals = spaceHolds(ws, kinds).goals;
  const today = dayOf();
  const year = Number(today.slice(0, 4));
  // The program it serves reads it, else the scope it sits in: one read of the whole tree, the scopes under it graded (VAN-0003).
  const serves = program?.id ?? scope?.id;
  // Live copies under it carry its work when it keeps none of its own; it then counts that work where they hold it.
  const live = b.source.mirrors.filter((c) => c.live);
  // With spaces under it, its moves read its own work alone; its health still grades the whole tree.
  // Its own work, and the areas under it, whole and their own, are one program read.
  const [press, goals, room, started, [view, under, ownFacts], edition, counts, sprints, capacity] = await Promise.all([
    pressIn(ctx, p, [ws.id]).then((m) => m.get(ws.id)),
    keepsGoals ? goalsWorkspace(ctx, p, ws.slug).then(async (g) => (await roomGoalsOf(ctx, p, [g], today)).get(g.id)) : Promise.resolve(undefined),
    roomModel(ctx, p, ws, work, registries),
    startedView(ctx, p, ws.id),
    serves
      ? Promise.all([programRead(ctx, p, serves, new Date(), true), keepsBelow(ctx.dbRead, p.orgId, serves)]).then(async ([r, below]) => {
          const mine = below ? r.own.get(r.view.scope.id) : undefined;
          return [r.view, r.view.programs.length ? await underRows(ctx, p, r) : undefined, mine] as const;
        })
      : Promise.resolve([undefined, undefined, undefined] as const),
    maybe<{ v: number | null; coverage: CoverageShown | null }>(
      ctx.dbRead,
      `select (select max(version)::int from standard_editions where org_id = $1 and scope = $2 and state = 'published') as v,
              (select jsonb_build_object('parts', c.parts, 'documented', c.documented, 'fresh', c.fresh, 'owned', c.owned, 'missing', c.missing) from space_coverage c where c.workspace_id = $3 and c.parts > 0) as coverage`,
      [p.orgId, bindingKey(scope?.id ?? '', program?.id ?? null), ws.id],
    ),
    live.length ? mirrorCounts(ctx, p, live.map((c) => c.slug)) : Promise.resolve(undefined),
    b.holdsItems ? spaceSprints(ctx, p, ws, today) : Promise.resolve<Awaited<ReturnType<typeof spaceSprints>>>({}),
    b.holdsItems ? capacityOf(ctx, p, { space: ws.id }) : Promise.resolve([]),
  ]);
  const copies = b.holdsItems ? [] : live;
  const pace = goals ? paceGoals(goals.shown, today) : undefined;
  // Late in the year, a space that keeps goals is asked for next year's once it holds none.
  const nextYear = nextYearHeld(keepsGoals, goals, pace, year);
  const record = (d: RoomModel['decided'][number]): RoomRecord => ({ ref: d.ref, title: d.title, status: d.status, on: d.decidedOn ?? d.updatedOn, href: recordUrl(d.workspace, d.ref) });
  const decided = room.decided.map(record);
  const ruling = room.ruling.map(record);
  const base = `/w/${encodeURIComponent(ws.slug)}`;
  const facts = view?.facts;
  const shipped = facts?.pulse.shipped ?? room.shipped;
  const mb: MovesBasics = { kinds, registries, ...(serves ? { serves } : {}), mirrored: copies.length > 0 };
  const own = ownFacts ?? facts;
  const m = movesIn({ ws, b: mb, today, ...(own ? { facts: own } : {}), asks: room, started, ...(press ? { press } : {}), ...(pace ? { pace } : {}), keepsGoals, nextYear, shipped, lined: (facts?.roadmap.length ?? 0) > 0 });
  const areas = ownFacts && under ? areasOf(under.rows) : undefined;
  const moves: SpaceMoves = { ...spaceMoves(m), ...(areas ? { own: `These are ${ws.name}'s own moves. Each ${areas.each} keeps its own on its Overview, listed in ${areas.card}.` } : {}) };
  // The owner's word and story win; else the program read grades it, and the story is the lead move's.
  const set = statusOf(ws.settings);
  const word = set?.word ?? view?.health.grade;
  const story = set?.story ? [{ text: set.story }] : [{ text: headline(m, moves.lead, word) }];
  const by = set ? await maybe<{ email: string | null }>(ctx.dbRead, 'select email from users where id = $1', [set.by]) : undefined;
  const health: OverviewHealth = { ...(word ? { word } : {}), story, why: whyChips(m, moves, facts), ...(set ? { set: { by: by?.email ?? 'its owner', on: set.on, story: !!set.story } } : {}), ...(areas ? { from: `${ws.name} and the ${areas.all} under it` } : {}), edit: !visiting && isWorkspaceOwner(p, ws) };
  const pulse: SpacePulse = spacePulse({
    href: base,
    year,
    // Its own two weeks when it holds work, or has no areas under it to count instead.
    holdsWork: b.holdsItems || !view?.programs.length,
    ...(copies[0] && counts ? { tracker: { name: trackerName(copies[0].tracker ?? 'tracker'), copies, counts } } : {}),
    shipped,
    ...(facts ? (facts.pulse.lead !== undefined ? { lead: facts.pulse.lead } : {}) : room.lead ? { lead: room.lead.days } : {}),
    building: facts?.next.filter((x) => x.running).length ?? 0,
    epics: facts?.next.length ?? 0,
    agents: facts?.agents.load.length ?? room.agents.filter((r) => r.live).length,
    filed: facts?.pulse.filed ?? room.incomingTotal,
    decided: room.decidedTotal,
    closed: facts?.pulse.closed ?? 0,
    acted: facts?.pulse.acted ?? 0,
    ruling: room.rulingTotal,
    ...(pace?.rows.length ? { goals: { behind: pace.rows.filter((r) => r.behind).length, total: pace.rows.length, daysLeft: pace.daysLeft } } : {}),
  });
  const elsewhere = copies.length && facts ? await builtElsewhere(ctx, p, facts, new Set([ws.slug, ...copies.map((c) => c.slug)])) : undefined;
  return {
    room: { ...room, decided, ruling, latest: room.latest.map(record) },
    moves,
    pulse,
    ...(facts ? { lineup: facts.roadmap } : {}),
    ...(sprints.lines ? { sprints: sprints.lines } : {}),
    ...(sprints.lineup ? { sprintLineup: sprints.lineup } : {}),
    ...(capacity.length ? { capacity } : {}),
    ...(elsewhere?.rows.length ? { elsewhere } : {}),
    ...(under ? { under } : {}),
    library: { records: room.records, ...(edition?.v ? { standard: Number(edition.v) } : {}), ...(edition?.coverage ? { coverage: edition.coverage } : {}) },
    ...(goals ? { goals: goals.shown } : {}),
    ...(pace ? { pace } : {}),
    health,
    docs: docs.slice(0, DOCS_SHOWN).map((d) => ({ slug: d.slug, name: d.name, form: d.form })),
    docsTotal: docs.length,
    hasWork: work.length > 0 && b.holdsItems,
    started,
  };
}

/** The scopes under it, worst first, each with its word; one with nothing tracked in it is not graded, and one no space works for says so. Each shown that a space serves names that space's first move and opens its Overview. */
async function underRows(ctx: AppContext, p: Principal, read: { readonly view: ProgramView; readonly whole: ReadonlyMap<string, ProgramFacts>; readonly own: ReadonlyMap<string, ProgramFacts> }): Promise<{ readonly rows: readonly UnderRow[]; readonly href: string }> {
  const { view } = read;
  const ids = view.programs.map((r) => r.scope);
  const lone = new Set((await ctx.dbRead.query<{ id: string }>('select u.sid as id from unnest($2::text[]) as u(sid) where not exists (select 1 from workspaces w where w.org_id = $1 and (w.scope = u.sid or w.program = u.sid))', [p.orgId, ids])).map((r) => r.id));
  const quiet = (r: ProgramView['programs'][number]): UnderRow['quiet'] => (lone.has(r.scope) ? 'no space' : r.quiet ? 'not graded' : undefined);
  const rows = view.programs.map((r): UnderRow & { readonly scope: string } => {
    const q = quiet(r);
    const why = q === 'no space' ? 'Nothing here yet.' : q ? 'No work tracked here.' : r.health.why[0];
    return { scope: r.scope, name: r.name, ...(r.kind ? { kind: r.kind } : {}), grade: r.health.grade, ...(q ? { quiet: q } : {}), ...(why ? { why } : {}), href: `/program/${encodeURIComponent(r.scope)}` };
  });
  // Graded scopes first, worst first as the program read orders them; then the quiet ones.
  const ordered = [...rows.filter((r) => !r.quiet), ...rows.filter((r) => r.quiet === 'not graded'), ...rows.filter((r) => r.quiet === 'no space')];
  const first = ordered.slice(0, UNDER_SHOWN);
  const spaces = await servingSpaces(ctx, p, first.filter((r) => r.quiet !== 'no space').map((r) => r.scope));
  // Each space's own work, and whether its tree lines anything up, came with the program read; a space that serves a scope it did not list is read for them all at once.
  const serves = [...new Set([...spaces.values()].flatMap((s) => (s.b.serves ? [s.b.serves] : [])))];
  const missing = serves.filter((s) => !read.own.has(s) || !read.whole.has(s));
  const [more, linesUp] = await Promise.all([programFactsOf(ctx, p, missing, new Date(), true), linesUpOf(ctx, p, missing)]);
  const own = new Map([...read.own, ...more]);
  const lined = new Set([...serves.filter((s) => (read.whole.get(s)?.roadmap.length ?? 0) > 0), ...linesUp]);
  const named = first.flatMap((r) => {
    const s = spaces.get(r.scope);
    if (!s) return [];
    const facts = s.b.serves ? own.get(s.b.serves) : undefined;
    return [{ scope: r.scope, ws: s.ws, b: s.b, ...(facts ? { facts } : {}), lined: !!facts?.roadmap.length || (!!s.b.serves && lined.has(s.b.serves)) }];
  });
  const nexts = new Map((await firstMoves(ctx, p, named)).map((n, i) => [named[i]!.scope, n] as const));
  const shown = first.map((r) => {
    const s = spaces.get(r.scope);
    if (!s) return r;
    const next = nexts.get(r.scope);
    return { ...r, ...(next ? { next } : {}), href: `/w/${encodeURIComponent(s.ws.slug)}` };
  });
  return { rows: [...shown, ...ordered.slice(UNDER_SHOWN)].map(({ scope: _, ...r }) => r), href: `/program/${encodeURIComponent(view.scope.id)}?part=programs` };
}

/**
 * The live space that serves each scope, a native one first, with what its
 * moves read, read for them all at once; a scope no space the reader may
 * open serves is left out, and its row stays as it was.
 */
async function servingSpaces(ctx: AppContext, p: Principal, scopes: readonly string[]): Promise<Map<string, { readonly ws: AccessibleWorkspace; readonly b: MovesBasics }>> {
  if (!scopes.length) return new Map();
  const at = await ctx.dbRead.query<{ scope: string; id: string }>(
    'select distinct on (coalesce(program, scope)) coalesce(program, scope) as scope, id from workspaces where org_id = $1 and disabled_at is null and coalesce(program, scope) = any($2::text[]) order by coalesce(program, scope), (sister_id is null) desc, created_at',
    [p.orgId, scopes],
  );
  const opened = await Promise.all(
    at.map(async ({ scope, id }) => {
      try {
        return { scope, ws: await requireWorkspaceById(ctx.db, p, id, 'viewer') };
      } catch (err) {
        if (err instanceof HttpError && (err.status === 403 || err.status === 404)) return undefined;
        throw err;
      }
    }),
  );
  const spaces = opened.filter((x) => x !== undefined);
  const ids = spaces.map((s) => s.ws.id);
  const kinds = ids.length ? await kindsIn(ctx.db, p.orgId, ids) : [];
  const work = kinds.filter((k) => !isGoal(k.definition));
  const [registries, held, all] = await Promise.all([
    listRegistries(ctx, p),
    // A space holds work when an item of one of its own work kinds sits in it, as holdsItems asks of one.
    work.length ? ctx.dbRead.query<{ id: string }>('select distinct u.ws as id from unnest($1::text[], $2::text[]) as u(ws, kind) where exists (select 1 from items i where i.workspace_id = u.ws and i.kind_id = u.kind)', [work.map((k) => k.workspace_id), work.map((k) => k.id)]) : Promise.resolve([]),
    heldSpaces(ctx.db, p.orgId),
  ]);
  const holds = new Set(held.map((r) => r.id));
  // Each space a live mirror sits under.
  const live = new Set(all.rows.flatMap((w) => (w.sister_id && !w.disabled_at && all.mirrored.has(w.id) ? [w.sister_id] : [])));
  return new Map(
    spaces.map(({ scope, ws }) => [scope, { ws, b: { kinds: kinds.filter((k) => k.workspace_id === ws.id), registries: registries.filter((r) => r.workspaceId === ws.id), serves: scope, mirrored: !holds.has(ws.id) && live.has(ws.id) } }] as const),
  );
}

/** The scopes under it that keep a space, by kind: "4 departments", and "department" when they share one, else "area"; and the title of the card that lists them all. */
function areasOf(rows: readonly UnderRow[]): { readonly all: string; readonly each: string; readonly card: string } | undefined {
  const kept = rows.filter((r) => r.quiet !== 'no space');
  if (!kept.length) return undefined;
  const kinds = new Map<string, number>();
  for (const r of kept) kinds.set(r.kind ?? 'area', (kinds.get(r.kind ?? 'area') ?? 0) + 1);
  const parts = [...kinds].map(([k, n]) => plural(n, k));
  return { all: parts.length > 1 ? `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)!}` : parts[0]!, each: kinds.size === 1 ? [...kinds.keys()][0]! : 'area', card: underTitle(rows.map((r) => r.kind)) };
}

/** Its lineup's open epics and next items that other spaces hold, each once, with those spaces' names. */
async function builtElsewhere(ctx: AppContext, p: Principal, f: ProgramFacts, own: ReadonlySet<string>): Promise<BuiltElsewhere> {
  const seen = new Set<string>();
  const lines = [...f.next.filter((x) => x.running).flatMap((x) => (x.next ? [{ ...x.next, state: 'building' }] : [])), ...f.roadmap.flatMap((h) => h.open.map((x) => ({ ...x, state: h.horizon === 'none' ? x.state : h.horizon.toLowerCase() })))].filter((x) => x.workspace !== undefined && !own.has(x.workspace) && !seen.has(x.key) && seen.add(x.key));
  const rows = lines.slice(0, ELSEWHERE_SHOWN);
  const slugs = [...new Set(rows.map((r) => r.workspace!))];
  const names = slugs.length ? await ctx.dbRead.query<{ name: string }>('select name from workspaces where org_id = $1 and slug = any($2::text[]) order by name', [p.orgId, slugs]) : [];
  return { rows: rows.map((r) => ({ key: r.key, title: r.title, state: r.state, href: itemHref(r.workspace!, r.key) })), spaces: names.map((n) => n.name) };
}

/** How many items of its lineup in other spaces it lists. */
const ELSEWHERE_SHOWN = 5;

