/**
 * A mirror's tracker setup, kept as the tracker has it on every run
 * (VAN-3052, VAN-3101). Each kind the mapping places tickets into takes the
 * tracker's workflow as its lifecycle (`mirror-workflow.ts`), with the moves
 * it allows and who makes each (`mirror-moves.ts`), on the
 * nearest shipped base (`mirror-base.ts`) or on the one kind that holds a
 * workflow several projects share (`mirror-shared.ts`), and the setup says
 * which base each landed on and what fit it poorly. What the tracker asks
 * people for goes with the moves and the kind's labels (`mirror-asks.ts`).
 * The mapping
 * maps each status to its own state, and each board is a shared view of
 * the kind's board (`mirror-boards.ts`). Each version is a milestone
 * (`mirror-versions.ts`), and each shared dashboard a dashboard of the space
 * (`mirror-dashboards.ts`). Each of its automation rules is a rule of the
 * kinds (`mirror-rules.ts`), and whom each component assigns is one too
 * (`mirror-components.ts`). A mapping that changes owes a full
 * read, so every item takes its exact status on the next run; the tickets
 * of this run are written by the new mapping already. What did not come
 * across is kept on the mirror (`setup`), for its Settings and its answer.
 * A setup that changes nothing writes nothing.
 */
import { componentValue, type SetupDashboards, type TrackerSetup } from '@vantage/connectors';
import type { AppContext } from '../context.ts';
import { maybe } from '../db/db.ts';
import { dayOf } from '../day.ts';
import { boardViewsAt, keepBoardViews } from '../prefs/board-views.ts';
import { placeOf } from '../prefs/display.ts';
import { isShipped, kindById, kindNamed, shippedDef, type KindDef, type KindRow } from '../tracking/kinds.ts';
import { parseMapping, type Mapping } from '../tracking/import-map.ts';
import { inKindTerms } from '../tracking/import-kinds.ts';
import { keepComponentNames, mirrorComponents } from './mirror-components.ts';
import { newNeeds, NO_ASKS, type KeptAsks } from './mirror-asks.ts';
import { declareMissingLabels, placedKinds, requireLabels, withStandardLabels } from './mirror-kind.ts';
import { liveMirrorBySource, writerOf, type MirrorRow } from './mirror.ts';
import { mirrorDashboards, type DashboardsOutcome } from './mirror-dashboards.ts';
import { tilePlace } from './mirror-place.ts';
import type { TilePlace } from './mirror-tiles.ts';
import { mirrorVersions } from './mirror-versions.ts';
import { boardOutcomes, boardViews, mergedViews, type BoardOutcome } from './mirror-boards.ts';
import { jqlsOf, mirrorRules } from './mirror-rules.ts';
import { placeAt, placeKept, siblingsOf, whomAndWhat, type KeptPlace } from './mirror-span.ts';
import type { SetupOutcome } from './move-report.ts';
import { drawsOwn, drawsWorkflow, drawWorkflow, holdsWorkflow, kindStatuses, remapped, typeIsOf, workflowOf, type FlowTarget, type Workflow } from './mirror-workflow.ts';
import { isBase, nearestBase, onBase } from './mirror-base.ts';
import { keptMoves, movesOf, typesOf, type FlowRead } from './mirror-moves.ts';
import { spaceTeams } from './mirror-who.ts';
import { sharedFlow } from './mirror-shared.ts';
import { diffWords } from '../setup/kind-diff.ts';
import type { Principal } from '../auth/principal.ts';
import { HttpError } from '../http.ts';
import type { SourceRow } from './repo.ts';
import { workspaceById } from '../workspace-by-id.ts';

/** What the mirror keeps of its tracker's setup: when it was read, and each thing that did not come across. */
export interface MirrorSetup {
  readonly read?: string;
  readonly lines?: readonly string[];
  /** How a board's filter reads against each of its types, for the boards of the site's other mirrors that show this project too (`mirror-span.ts`). */
  readonly places?: readonly KeptPlace[];
  /** Whether it has read the tracker's versions once: a mirror whose tickets were read before it did reads them all again, for the versions each names. */
  readonly versions?: boolean;
  /** Each component's value by its id there, so the next run tells one renamed or removed. */
  readonly components?: Readonly<Record<string, string>>;
  /** What it wrote of the tracker's own asks on each kind, by its address, so the next run tells them from an owner's. */
  readonly asks?: Readonly<Record<string, KeptAsks>>;
}

/** Each field the mapping fills as a label, by its name in lower case as a board's filter names it: as the mapping names it, and a custom field by its id also by its name on the site. */
function labelFields(mapping: Mapping, setup: TrackerSetup): Map<string, { label: string; values?: Readonly<Record<string, string>> | undefined }> {
  const names = new Map((setup.fields ?? []).map((f) => [f.id.toLowerCase(), f.name.toLowerCase()]));
  const out = new Map<string, { label: string; values?: Readonly<Record<string, string>> | undefined }>();
  for (const [field, map] of Object.entries(mapping.labels)) {
    if (!map || !('label' in map)) continue;
    const l = { label: map.label, ...(map.values ? { values: map.values } : {}) };
    out.set(field.toLowerCase(), l);
    const name = names.get(field.toLowerCase());
    if (name && !out.has(name)) out.set(name, l);
  }
  // A filter names a component by its id or its name, where the field holds its value.
  const component = out.get('components');
  if (component) {
    const values = new Map((setup.components?.list ?? []).flatMap((c): [string, string | undefined][] => [c.id, c.name].map((n) => [n, component.values ? component.values[componentValue(c.name)] : componentValue(c.name)])));
    const l = { label: component.label, values: { ...component.values, ...Object.fromEntries([...values].flatMap(([n, v]) => (v ? [[n, v]] : []))) } };
    for (const name of ['components', 'component']) out.set(name, l);
  }
  // A filter names the issue type by any of three names.
  const type = out.get('issue type');
  if (type) for (const name of ['issuetype', 'type']) if (!out.has(name)) out.set(name, type);
  return out;
}

/** What lets a mirror's sign-in read who may make each move. */
export const MOVES_REACH = "Administer Jira, or Administer projects for a workflow of the project's own";

/** What a mirror's setup says of a kind whose tracker's moves this run could not read. */
export const movesUnread = (kind: string, why: string, kept: boolean): string =>
  `workflow of ${kind}: the tracker's moves were not read: ${why}. ${kept ? 'The moves of the last read stand' : 'Every move between two states is drawn'} until its connector's account may read them, which in Jira takes ${MOVES_REACH}`;

export interface SetupResult {
  /** The kinds whose lifecycle the tracker's workflow changed. */
  readonly drawn: readonly string[];
  readonly remapped: boolean;
  readonly views: number;
  readonly lines: readonly string[];
  /** What each part came to, for the move report. */
  readonly outcome: SetupOutcome;
}

/** What changes in the labels a kind's new items must name: the tracker's asks now against what the mirror made it ask before. One the kind requires itself is left to it. A run that could not read every rule drops none. */
function mustOf(kind: KindRow, wrote: readonly string[], now: readonly string[] | undefined, whole: boolean): { readonly on: readonly string[]; readonly off: readonly string[]; readonly def: KindDef } {
  const on = (now ?? []).filter((n) => !kind.definition.labels.find((l) => l.name === n)?.required);
  const off = now && whole ? wrote.filter((l) => !now.includes(l)) : [];
  const labels = kind.definition.labels.map(({ required, ...l }) => (on.includes(l.name) || (required && !off.includes(l.name)) ? { ...l, required: true as const } : l));
  return { on, off, def: { ...kind.definition, labels } };
}

export async function applyTrackerSetup(ctx: AppContext, source: Pick<SourceRow, 'id' | 'org_id'>, setup: TrackerSetup): Promise<SetupResult | undefined> {
  const m = await liveMirrorBySource(ctx.db, source.id);
  if (!m?.kind_id || m.tracker !== 'jira') return undefined;
  const home = await kindById(ctx.db, m.kind_id);
  if (!home || !setup.statuses.length) return undefined;
  const p = writerOf(source, m);
  const { mapping, written } = await inKindTerms(ctx.db, m.org_id, parseMapping(m.mapping), home.address.split('/')[0]);
  // A board's filter, and a dashboard's, also names the fields every mirror carries.
  const carried = withStandardLabels(mapping, m.standard);
  const lines: string[] = [];
  const teams = await spaceTeams(ctx.db, m.org_id, m.workspace_id);
  const drawn: string[] = [];
  const asks: Record<string, KeptAsks> = { ...m.setup?.asks };
  const undrawn: string[] = [];
  const moves: FlowRead[] = [];
  const unreadMoves = new Set<string>();
  const flows = new Map<string, { kind: KindRow; w: Workflow }>();
  const ws = await workspaceById(ctx.db, m.workspace_id);
  const by = `connector:${source.id}`;
  const require = async (kind: KindRow, on: readonly string[], off: readonly string[]): Promise<boolean> => {
    if (!on.length && !off.length) return true;
    try {
      await requireLabels(ctx, p, (await kindById(ctx.db, kind.id)) ?? kind, on, off);
      return true;
    } catch (err) {
      if (!(err instanceof HttpError) || err.status >= 500) throw err;
      lines.push(`new items of ${kind.address}: the hub did not take what its tracker asks for (${[...on, ...off].join(', ')}): ${err.message}`);
      return false;
    }
  };
  // The field each component is a value of stands before a rule or a new item's asks name it.
  if (setup.components?.list.length) await declareMissingLabels(ctx, p, m.workspace_id, home, carried, [], false).catch((err: unknown) => (lines.push(`components: their field was not declared: ${(err as Error).message}`), []));
  const placed = await placedKinds(ctx, m.workspace_id, (await kindById(ctx.db, home.id)) ?? home, mapping);
  for (const kind of placed) {
    const statuses = kindStatuses(setup, mapping, kind, home);
    if (!statuses.length) continue;
    const raw = workflowOf(setup, statuses, kind, mapping);
    if (!raw.states.length) continue;
    const isOf = typeIsOf(mapping, kind, home);
    const types = typesOf(setup, isOf);
    const wrote = m.setup?.asks?.[kind.address] ?? NO_ASKS;
    const whole = (setup.workflows ?? []).length > 0 && !setup.workflows_unread;
    const fresh = newNeeds(setup, kind.address, types, setup.workflows ?? [], { mapping: carried, def: kind.definition });
    const must = mustOf(kind, wrote.required, fresh.labels, whole);
    lines.push(...fresh.lines);
    const read = movesOf(setup, isOf, raw.states, raw.stateOf, teams, { mapping: carried, def: must.def });
    const landing = nearestBase({ ...raw, moves: read.moves }, raw.chosen);
    const had = drawsOwn(kind) ? kind.definition : undefined;
    const laid = onBase({ ...raw, moves: read.moves, roles: read.roles }, landing, had, wrote.moves);
    // A run that could not read the moves keeps the ones an earlier run did.
    const kept = read.unread ? keptMoves(kind.definition, m.setup?.read !== undefined && holdsWorkflow(kind), laid.states) : undefined;
    const w: Workflow = kept ? { ...laid, ...kept } : laid;
    lines.push(...(read.unread ? [movesUnread(kind.address, read.unread, !!kept)] : read.lines.filter((l) => !lines.includes(l))));
    moves.push(...read.flows);
    if (read.unread) unreadMoves.add(read.unread);
    const own: FlowTarget = { base: landing.base, own: true };
    const fit = diffWords(landing.diff);
    const said = `workflow of ${kind.address}: lands on ${landing.base}${fit ? `; what fits it poorly: ${fit}` : ', as it stands'}`;
    const asBase = isBase(landing) && !w.moves;
    const shared = asBase ? undefined : await sharedFlow(ctx, p, kind, w, landing).catch((err: unknown) => {
      if (!(err instanceof HttpError) || err.status >= 500) throw err;
      lines.push(`workflow of ${kind.address}: draws its workflow itself, as the hub made no shared one: ${err.message}`);
      return undefined;
    });
    const target: FlowTarget = asBase ? { base: landing.base, own: false } : shared ? { base: shared.kind.address, own: false } : own;
    let on = target;
    // A label no longer needed is freed before the moves that may clear it, and one needed now is asked for once none does.
    await require(kind, [], must.off);
    if (!drawsWorkflow(kind, w, target)) {
      const put = (t: FlowTarget) => drawOn(ctx, p, kind, w, mapping, t, ws, by);
      const refused = await put(target);
      const again = refused && shared ? await put(own) : refused;
      if (again) {
        lines.push(`${said}; not drawn, as ${again}`);
        asks[kind.address] = { moves: wrote.moves, required: wrote.required.filter((l) => !must.off.includes(l)) };
        undrawn.push(again);
        continue;
      }
      if (refused) {
        lines.push(`${said}; draws it itself, as it cannot build on the workflow ${shared!.others.join(', ')} share, ${shared!.kind.address}: ${refused}`);
        on = own;
      }
      drawn.push(kind.address);
    }
    if (on === target) lines.push(shared ? `${said}; shared with ${shared.others.join(', ')}, so it builds on ${shared.kind.address}` : said);
    const added = await require(kind, must.on, []);
    asks[kind.address] = { moves: kept ? wrote.moves : laid.wrote, required: [...wrote.required.filter((l) => !must.off.includes(l)), ...(added ? must.on : [])] };
    flows.set(kind.address, { kind: (await kindById(ctx.db, kind.id)) ?? kind, w });
  }
  const text = remapped(m.mapping, mapping, new Map([...flows].map(([k, v]) => [k, v.w])), written);
  // A new mapping owes a full read, and starts the list of what it could not place again.
  if (text !== undefined) await ctx.db.query("update workspace_mirrors set mapping = $2, read_all = true, unmapped = '{}'::jsonb where workspace_id = $1", [m.workspace_id, text]);
  let views = 0;
  const labels = labelFields(carried, setup);
  const boards: ReadonlyMap<string, BoardOutcome>[] = [];
  const settings = ws ? ((await maybe<{ settings: Record<string, unknown> }>(ctx.db, 'select settings from workspaces where id = $1', [m.workspace_id]))?.settings ?? {}) : {};
  const places = [...flows.values()].map(({ kind, w }) => placeKept(setup, kind.address, w, labels));
  const named = await whomAndWhat(ctx.db, m, [...setup.boards.flatMap((b) => b.filter ?? []), ...jqlsOf(setup.automations?.list)]);
  const own = places.map((k) => placeAt(m.project, k, mapping.people, named));
  const siblings = await siblingsOf(ctx.db, m, named);
  for (const { kind, w } of flows.values()) {
    if (!ws) break;
    const place = placeOf(ws.slug, kind.address);
    const before = boardViewsAt(settings, place);
    const made = boardViews(setup, kind, w, { own: own.find((x) => x.kind === kind.address)!, kin: own.filter((x) => x.kind !== kind.address), siblings }, by, dayOf(), before);
    lines.push(...made.lines);
    boards.push(made.boards);
    views += made.views.length;
    const next = mergedViews(before, by, made.views);
    if (JSON.stringify(next) !== JSON.stringify(before)) await keepBoardViews(ctx.db, m.workspace_id, place, next);
  }
  const kinds = [...flows.values()].sort((a, b) => Number(b.kind.id === home.id) - Number(a.kind.id === home.id));
  const rules = await mirrorRules(ctx, p, { project: m.project, home: home.address, kinds, setup, mapping, labels, named });
  lines.push(...rules.lines);
  const assigns = setup.components ? await mirrorComponents(ctx, p, m, kinds.map((k) => k.kind), setup.components, carried) : undefined;
  lines.push(...(assigns?.lines ?? []));
  const components = await keepComponentNames(ctx, m, setup.components, carried);
  const known = await keepVersions(ctx, p, m, setup, lines);
  const tiles = setup.dashboards ? tilePlace(m.project, setup, setup.dashboards, { placed, undrawn: placed.some((k) => !flows.has(k.address) && kindStatuses(setup, mapping, k, home).length > 0), flows: [...flows.values()], mapping, labels }) : undefined;
  const drew = setup.dashboards && ws && tiles ? await keepDashboards(ctx, m, ws.slug, setup.dashboards, tiles, lines) : undefined;
  await ctx.db.query('update workspace_mirrors set setup = $2 where workspace_id = $1', [m.workspace_id, JSON.stringify({ read: new Date().toISOString(), lines, places, ...(known ? { versions: true } : {}), ...(components ? { components } : {}), ...(Object.keys(asks).length ? { asks } : {}) } satisfies MirrorSetup)]);
  ctx.log.info('mirror.setup.kept', { workspaceId: m.workspace_id, sourceId: source.id, statuses: setup.statuses.length, boards: setup.boards.length, drawn: drawn.length, remapped: text !== undefined, views, rules: rules.written, assigns: assigns?.written ?? 0, lines: lines.length });
  const outcome: SetupOutcome = { mapping: carried, place: tiles?.jql ?? (own.find((x) => x.kind === home.address) ?? own[0])?.at, boards: boardOutcomes(setup.boards, boards), undrawn, moves, movesUnread: [...unreadMoves], rules: rules.became, ...(drew ? { drew } : {}), lines };
  return { drawn, remapped: text !== undefined, views, lines, outcome };
}

/** Writes the setup's versions as milestones, adding what did not come across to the setup's lines; answers whether the mirror knows its versions now. */
async function keepVersions(ctx: AppContext, p: Principal, m: MirrorRow, setup: TrackerSetup, lines: string[]): Promise<boolean> {
  const before = m.setup?.versions === true;
  if (!setup.versions) return before;
  try {
    lines.push(...(await mirrorVersions(ctx, p, m, setup.versions)).lines);
  } catch (err) {
    lines.push(`versions: not written: ${(err as Error).message}`);
    ctx.log.warn('mirror.versions.failed', { workspaceId: m.workspace_id, error: (err as Error).message });
    return before;
  }
  if (!setup.versions.list.length) return before || !setup.versions.unread;
  if (!before) await ctx.db.query('update workspace_mirrors set read_all = true where workspace_id = $1', [m.workspace_id]);
  return true;
}

/** Draws the setup's dashboards in the space, adding what did not come across to the setup's lines. */
async function keepDashboards(ctx: AppContext, m: MirrorRow, space: string, dashboards: SetupDashboards, at: TilePlace, lines: string[]): Promise<DashboardsOutcome | undefined> {
  try {
    const drew = await mirrorDashboards(ctx, m, space, dashboards, at);
    lines.push(...drew.lines);
    return drew;
  } catch (err) {
    lines.push(`dashboards: not written: ${(err as Error).message}`);
    ctx.log.warn('mirror.dashboards.failed', { workspaceId: m.workspace_id, error: (err as Error).message });
    return undefined;
  }
}

/**
 * Puts the kind on its target; answers why the hub refused it, with the
 * board's views as they were. The mirror's own board views follow the
 * workflow, so they are taken off first and made again once it is drawn:
 * only setup a person made can hold the draw back.
 */
async function drawOn(ctx: AppContext, p: Principal, kind: KindRow, w: Workflow, mapping: Mapping, target: FlowTarget, ws: { slug: string } | undefined, by: string): Promise<string | undefined> {
  const place = ws ? placeOf(ws.slug, kind.address) : undefined;
  const settings = (await maybe<{ settings: Record<string, unknown> }>(ctx.db, 'select settings from workspaces where id = $1', [kind.workspace_id]))?.settings ?? {};
  const before = place ? boardViewsAt(settings, place) : [];
  const mine = before.some((v) => v.by === by);
  if (place && mine) await keepBoardViews(ctx.db, kind.workspace_id, place, before.filter((v) => v.by !== by));
  const base = isShipped(target.base) ? shippedDef(target.base) : ((await kindNamed(ctx.db, kind.org_id, target.base))?.definition ?? kind.definition);
  try {
    await drawWorkflow(ctx, p, kind, w, mapping, target, base);
    return undefined;
  } catch (err) {
    if (!(err instanceof HttpError) || err.status >= 500) throw err;
    if (place && mine) await keepBoardViews(ctx.db, kind.workspace_id, place, before);
    return err.message;
  }
}
