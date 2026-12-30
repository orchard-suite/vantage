/**
 * A tracker's workflow as the mirror kind's lifecycle (VAN-3052, VAN-3101).
 * Each status a kind's ticket types move through is one state of the kind,
 * named as the tracker names it, in the order the tracker's boards show
 * them and then by where the tracker files them. A state takes the class
 * the mapping already gave the status, so an owner's choice (canceled is
 * parked, not done) stands; a status the mapping never placed takes the
 * tracker's class. The workflow then lands on the nearest shipped base
 * (`mirror-base.ts`, VAN-3179 point 4), or on the kind that holds a
 * workflow several projects share. Its moves are the ones the tracker's
 * workflow allows, each for who may make it (`mirror-moves.ts`, VAN-3175);
 * where they were never read, or every one is open to any member, the
 * lifecycle is free: every move between two states is drawn. The kind names its base and draws only a lifecycle that differs from it, the
 * states it no longer draws restated to the nearest one, and the mapping
 * maps each status to its own state.
 */
import { isMap, isSeq, parseDocument, type Document as YamlDocument, type YAMLMap } from 'yaml';
import type { SetupStatus, TrackerSetup } from '@vantage/connectors';
import type { KindLabel, LifecycleMove, LifecycleState } from '@vantage/model';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { HttpError } from '../http.ts';
import { documentById, headVersion } from '../documents/repo.ts';
import { saveDocument } from '../documents/save.ts';
import { DAY_LABELS, type KindDef, type KindRow } from '../tracking/kinds.ts';
import type { Mapping } from '../tracking/import-map.ts';
import { ruleNames } from '../tracking/rules.ts';
import { stateIdOf } from './mirror-ids.ts';
import { mirrorRoles, moveMarks, type KindRoles } from './mirror-moves.ts';

/** The id of the lifecycle view a mirror draws in its kind's document. */
export const WORKFLOW_VIEW = 'tracker-workflow';

/** What `from` starts with on a kind's rule the mirror wrote from its tracker's own (`mirror-rules.ts`). */
export const RULE_FROM = 'jira:';

/** Whether a ticket type's tickets are of the kind: as the mapping places the type, or always when the mapping picks kinds by another field. */
export function typeIsOf(mapping: Mapping, kind: KindRow, home: KindRow): (type: string) => boolean {
  return (type) => mapping.type !== 'Issue Type' || (mapping.kinds[type] ?? home.address) === kind.address;
}

/** The statuses a kind's tickets move through: those of the ticket types the mapping places in it, or all when the mapping picks kinds by another field. */
export function kindStatuses(setup: TrackerSetup, mapping: Mapping, kind: KindRow, home: KindRow): SetupStatus[] {
  const isOf = typeIsOf(mapping, kind, home);
  return setup.statuses.filter((s) => s.types.some(isOf));
}

const CLASS_ORDER = ['not-started', 'in-progress', 'done'] as const;

/** The statuses in the order the boards show them, then the rest by class, as the tracker lists them. */
function ordered(setup: TrackerSetup, statuses: readonly SetupStatus[]): SetupStatus[] {
  const byId = new Map(statuses.map((s) => [s.id, s]));
  const out = new Map<string, SetupStatus>();
  for (const b of setup.boards) for (const c of b.columns) for (const id of c.statuses) if (byId.has(id) && !out.has(id)) out.set(id, byId.get(id)!);
  for (const cls of CLASS_ORDER) for (const s of statuses) if (s.class === cls && !out.has(s.id)) out.set(s.id, s);
  return [...out.values()];
}

/** The kind's lifecycle as the tracker's workflow, each status with its state; the classes the mapping chose stand. */
export interface Workflow {
  readonly states: readonly LifecycleState[];
  /** Each status, by its tracker id, to its state; a status the mapping leaves out (~) is not here. */
  readonly stateOf: ReadonlyMap<string, string>;
  /** The kind's part of the mapping: each status's name to its state, or null where it was left out. */
  readonly mapped: Readonly<Record<string, string | null>>;
  /** The states whose class the mapping chose, which stands on any base. */
  readonly chosen: ReadonlySet<string>;
  /** The moves the tracker allows, each with who makes it; absent where every move is open to any member. */
  readonly moves?: readonly LifecycleMove[] | undefined;
  /** The roles those moves name that the kind declares. */
  readonly roles?: KindRoles | undefined;
}

/** What a kind builds on for its workflow: a shipped base or the kind that holds a shared one, and whether it draws a lifecycle of its own on it. */
export interface FlowTarget {
  readonly base: string;
  readonly own: boolean;
}

export function workflowOf(setup: TrackerSetup, statuses: readonly SetupStatus[], kind: KindRow, mapping: Mapping): Workflow {
  const before = mapping.states[kind.address] ?? {};
  const had = new Map(kind.definition.states.map((s) => [s.id, s]));
  const taken = new Set<string>();
  const states: LifecycleState[] = [];
  const stateOf = new Map<string, string>();
  const mapped: Record<string, string | null> = {};
  const chosen = new Set<string>();
  for (const s of ordered(setup, statuses)) {
    if (before[s.name] === null) {
      mapped[s.name] = null;
      continue;
    }
    let id = stateIdOf(s.name);
    for (let n = 2; taken.has(id); n++) id = `${stateIdOf(s.name)}-${n}`;
    taken.add(id);
    const chose = before[s.name];
    const cls = chose !== undefined && chose !== null ? had.get(chose)?.class : undefined;
    if (cls) chosen.add(id);
    states.push({ id, text: s.name, class: cls ?? s.class });
    stateOf.set(s.id, id);
    mapped[s.name] = id;
  }
  return { states, stateOf, mapped, chosen };
}

/** Whether the kind draws its lifecycle in its own document as the mirror's workflow. */
export const drawsOwn = (kind: KindRow): boolean => kind.definition.drawnIn.view === WORKFLOW_VIEW && !kind.definition.drawnIn.shipped && !kind.definition.drawnIn.kind;

/** Whether the kind lets the workflow's moves be made by the same people. */
function sameMoves(d: KindDef, w: Workflow): boolean {
  if (!w.moves) return !!d.free;
  if (d.free || Object.entries(w.roles ?? {}).some(([role, who]) => d.roles[role]?.join() !== who.join())) return false;
  return moveMarks(d.moves).join('\n') === moveMarks(w.moves).join('\n');
}

/** Whether the kind already follows this workflow on this target. */
export function drawsWorkflow(kind: KindRow, w: Workflow, target: FlowTarget): boolean {
  const d = kind.definition;
  if (d.base !== target.base || drawsOwn(kind) !== target.own) return false;
  // A kind that follows its base draws the states in the base's order.
  const at = (i: number) => (target.own ? w.states[i] : w.states.find((s) => s.id === d.states[i]!.id));
  if (!sameMoves(d, w)) return false;
  return d.states.length === w.states.length && d.states.every((s, i) => s.id === at(i)?.id && s.text === at(i)?.text && s.class === at(i)?.class);
}

/**
 * Where each state the kind draws now and the workflow does not goes: the
 * state of the first status the mapping sent there, else the first state
 * of its class, else the start.
 */
function restateOf(kind: KindRow, w: Workflow, mapping: Mapping): Record<string, string> {
  const drawn = new Set(w.states.map((s) => s.id));
  const before = mapping.states[kind.address] ?? {};
  const out: Record<string, string> = {};
  for (const [from, to] of Object.entries(kind.definition.restate ?? {})) if (!drawn.has(from) && drawn.has(to)) out[from] = to;
  for (const s of kind.definition.states) {
    if (drawn.has(s.id)) continue;
    const sent = Object.entries(before).find(([name, st]) => st === s.id && w.mapped[name])?.[0];
    out[s.id] = (sent ? w.mapped[sent] : undefined) ?? w.states.find((x) => x.class === s.class)?.id ?? w.states[0]!.id;
  }
  return out;
}

/** The lifecycle view, written into the document's views in place of the one the mirror drew before; none when the kind follows its base. */
export function setView(text: YamlDocument, name: string, w: Pick<Workflow, 'states' | 'moves'> | undefined): void {
  if (!isSeq(text.get('views'))) text.set('views', text.createNode([]));
  const seq = text.get('views');
  if (!isSeq(seq)) throw new HttpError(409, `${name}'s document has no views list`);
  const at = seq.items.findIndex((v) => isMap(v) && v.get('id') === WORKFLOW_VIEW);
  if (!w) {
    if (at >= 0) seq.items.splice(at, 1);
    return;
  }
  // Where the tracker's moves are not known, any card goes anywhere (VAN-3154).
  const view = { id: WORKFLOW_VIEW, kind: 'lifecycle', title: `How ${name} moves in its tracker`, question: 'Where does each ticket stand, as its tracker says?', direction: 'right', ...(w.moves ? {} : { free: true }), states: w.states, moves: w.moves ?? [] };
  const node = text.createNode(view);
  for (const list of ['states', 'moves']) {
    const items: unknown = node.get(list);
    if (isSeq(items)) for (const item of items.items) if (isMap(item)) item.flow = true;
  }
  if (at >= 0) seq.items[at] = node;
  else seq.items.push(node);
}

/** The labels the kind has now that its new base lacks and its file does not name, which it keeps as its own. */
function keptLabels(kind: KindRow, base: Pick<KindDef, 'labels'>, own: ReadonlySet<string>): KindLabel[] {
  return kind.definition.labels.filter((l) => !own.has(l.name) && !base.labels.some((b) => b.name === l.name) && !DAY_LABELS.some((d) => d.name === l.name));
}

/** The kind's own roles with the ones its moves name now in place of those the mirror wrote before; a role a person declared stays. */
function setRoles(text: YamlDocument, block: YAMLMap, kind: KindRow, roles: KindRoles): void {
  const own = block.get('roles');
  const had = isMap(own) ? Object.keys(mirrorRoles(kind.definition.roles)).filter((r) => own.has(r)) : [];
  for (const r of had) if (!roles[r]) text.deleteIn(['kind', 'roles', r]);
  for (const [r, who] of Object.entries(roles)) text.setIn(['kind', 'roles', r], text.createNode(who, { flow: true }));
  const left = block.get('roles');
  if (isMap(left) && !left.items.length) block.delete('roles');
}

/** Puts the kind on its target: names the base, draws the workflow as its own lifecycle where it differs, keeps its labels, and restates what it no longer draws. */
export async function drawWorkflow(ctx: AppContext, p: Principal, kind: KindRow, w: Workflow, mapping: Mapping, target: FlowTarget, base: Pick<KindDef, 'labels'>): Promise<void> {
  const doc = kind.document_id ? await documentById(ctx.db, kind.document_id) : undefined;
  const head = doc ? await headVersion(ctx.db, doc) : undefined;
  if (!doc || !head) throw new HttpError(409, `kind ${kind.address}'s document is gone`);
  const text = parseDocument(head.yaml);
  const block = text.get('kind');
  if (!isMap(block)) throw new HttpError(409, `kind ${kind.address}'s document has no kind block`);
  setView(text, kind.definition.name, target.own ? w : undefined);
  setRoles(text, block, kind, target.own ? (w.roles ?? {}) : {});
  // A rule the mirror wrote follows its tracker's workflow: one that names a state no longer drawn is taken off, and the same run writes it again.
  const drawn = new Set(w.states.map((s) => s.id));
  const rules = block.get('rules');
  const stale = new Set((kind.definition.rules ?? []).filter((r) => r.from?.startsWith(RULE_FROM) && [...ruleNames(r).own.states].some((s) => !drawn.has(s))).map((r) => r.id));
  if (isSeq(rules) && stale.size) rules.items = rules.items.filter((r) => !(isMap(r) && stale.has(String(r.get('id')))));
  block.set('base', target.base);
  if (target.own) block.set('lifecycle', WORKFLOW_VIEW);
  else block.delete('lifecycle');
  const labels = block.get('labels');
  const own = new Set(isSeq(labels) ? labels.items.flatMap((l) => (isMap(l) ? [String(l.get('name'))] : [])) : []);
  const keep = keptLabels(kind, base, own);
  if (keep.length && !isSeq(labels)) block.set('labels', text.createNode([]));
  for (const l of keep) text.addIn(['kind', 'labels'], text.createNode(l, { flow: true }));
  const restate = restateOf(kind, w, mapping);
  if (Object.keys(restate).length) block.set('restate', text.createNode(restate, { flow: true }));
  else block.delete('restate');
  const r = await saveDocument(ctx, {
    orgId: kind.org_id,
    workspaceId: kind.workspace_id,
    documentId: doc.id,
    yaml: text.toString(),
    expectedVersionId: head.id,
    message: `the tracker's workflow as ${kind.address}'s lifecycle, on ${target.base}: ${w.states.length} states${w.moves ? ` and ${w.moves.length} moves` : ''}`,
    authorUserId: p.userId.startsWith('connector:') ? null : p.userId,
    writer: p,
    who: p.userId,
    surface: p.surface,
  });
  if (r.status === 'conflict') throw new HttpError(409, `kind ${kind.address} changed while the mirror drew its lifecycle; the next run draws it again`);
}

/** The mapping's text with each kind's states as the workflow maps them, the rest of its text as it was; undefined when nothing changes. */
export function remapped(text: string, mapping: Mapping, byKind: ReadonlyMap<string, Workflow>, written: ReadonlyMap<string, string>): string | undefined {
  let changed = false;
  const doc = parseDocument(text);
  for (const [kind, w] of byKind) {
    const before = mapping.states[kind] ?? {};
    if (Object.keys(before).length === Object.keys(w.mapped).length && Object.entries(w.mapped).every(([k, v]) => before[k] === v)) continue;
    changed = true;
    // The file keeps the name it gave the kind.
    doc.setIn(['states', written.get(kind) ?? kind], doc.createNode(w.mapped));
  }
  return changed ? doc.toString() : undefined;
}
