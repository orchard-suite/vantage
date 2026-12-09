/**
 * A tracker's workflow as the mirror kind's lifecycle (VAN-3052, VAN-3101).
 * Each status a kind's ticket types move through is one state of the kind,
 * named as the tracker names it, in the order the tracker's boards show
 * them and then by where the tracker files them. A state takes the class
 * the mapping already gave the status, so an owner's choice (canceled is
 * parked, not done) stands; a status the mapping never placed takes the
 * tracker's class. The tracker's transitions are not read, so every move
 * between two states is drawn. The kind draws the lifecycle in its own
 * document, the states it no longer draws restated to the nearest one, and
 * the mapping maps each status to its own state.
 */
import { isMap, isSeq, parseDocument, type Document as YamlDocument } from 'yaml';
import type { SetupStatus, TrackerSetup } from '@vantage/connectors';
import type { LifecycleMove, LifecycleState } from '@vantage/model';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { HttpError } from '../http.ts';
import { documentById, headVersion } from '../documents/repo.ts';
import { saveDocument } from '../documents/save.ts';
import type { KindRow } from '../tracking/kinds.ts';
import type { Mapping } from '../tracking/import-map.ts';

/** The id of the lifecycle view a mirror draws in its kind's document. */
export const WORKFLOW_VIEW = 'tracker-workflow';

/** A state id from a status's name: lower case words joined by dashes, starting with a letter. */
export function stateIdOf(name: string): string {
  const s = name
    .normalize('NFKD')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
  return /^[a-z]/.test(s) ? s : `s-${s || 'status'}`;
}

/** The statuses a kind's tickets move through: those of the ticket types the mapping places in it, or all when the mapping picks kinds by another field. */
export function kindStatuses(setup: TrackerSetup, mapping: Mapping, kind: KindRow, home: KindRow): SetupStatus[] {
  if (mapping.type !== 'Issue Type') return [...setup.statuses];
  const kindOf = (type: string): string => mapping.kinds[type] ?? home.address;
  return setup.statuses.filter((s) => s.types.some((t) => kindOf(t) === kind.address));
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
}

export function workflowOf(setup: TrackerSetup, statuses: readonly SetupStatus[], kind: KindRow, mapping: Mapping): Workflow {
  const before = mapping.states[kind.address] ?? {};
  const had = new Map(kind.definition.states.map((s) => [s.id, s]));
  const own = kind.definition.drawnIn.view === WORKFLOW_VIEW && !kind.definition.drawnIn.shipped && !kind.definition.drawnIn.kind;
  const taken = new Set<string>();
  const states: LifecycleState[] = [];
  const stateOf = new Map<string, string>();
  const mapped: Record<string, string | null> = {};
  for (const s of ordered(setup, statuses)) {
    if (before[s.name] === null) {
      mapped[s.name] = null;
      continue;
    }
    let id = stateIdOf(s.name);
    for (let n = 2; taken.has(id); n++) id = `${stateIdOf(s.name)}-${n}`;
    taken.add(id);
    const chose = before[s.name];
    const cls = (chose !== undefined && chose !== null ? had.get(chose)?.class : undefined) ?? s.class;
    // What an owner added to a state the mirror drew before (a limit, a page) stays.
    const kept = own ? had.get(id) : undefined;
    states.push({ ...(kept ?? {}), id, text: s.name, class: cls });
    stateOf.set(s.id, id);
    mapped[s.name] = id;
  }
  return { states, stateOf, mapped };
}

/** Every move between two states, in the lifecycle's order. */
const everyMove = (states: readonly LifecycleState[]): LifecycleMove[] => states.flatMap((a) => states.filter((b) => b.id !== a.id).map((b) => ({ from: a.id, to: b.id })));

/** Whether the kind already draws this workflow as the mirror's own lifecycle. */
export function drawsWorkflow(kind: KindRow, w: Workflow): boolean {
  const d = kind.definition;
  if (d.drawnIn.view !== WORKFLOW_VIEW || d.drawnIn.shipped || d.drawnIn.kind) return false;
  return d.states.length === w.states.length && d.states.every((s, i) => s.id === w.states[i]!.id && s.text === w.states[i]!.text && s.class === w.states[i]!.class);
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

/** The lifecycle view, written into the document's views in place of the one the mirror drew before. */
function setView(text: YamlDocument, kind: KindRow, w: Workflow): void {
  const view = { id: WORKFLOW_VIEW, kind: 'lifecycle', title: `How ${kind.definition.name} moves in its tracker`, question: 'Where does each ticket stand, as its tracker says?', direction: 'right', states: w.states, moves: everyMove(w.states) };
  const node = text.createNode(view);
  for (const key of ['states', 'moves'] as const) {
    const seq = node.get(key);
    if (isSeq(seq)) for (const item of seq.items) if (isMap(item)) item.flow = true;
  }
  const views = text.get('views');
  if (!isSeq(views)) {
    text.set('views', text.createNode([]));
  }
  const seq = text.get('views');
  if (!isSeq(seq)) throw new HttpError(409, `kind ${kind.address}'s document has no views list`);
  const at = seq.items.findIndex((v) => isMap(v) && v.get('id') === WORKFLOW_VIEW);
  if (at >= 0) seq.items[at] = node;
  else seq.items.push(node);
}

/** Draws the workflow as the kind's own lifecycle, restating what it no longer draws. */
export async function drawWorkflow(ctx: AppContext, p: Principal, kind: KindRow, w: Workflow, mapping: Mapping): Promise<void> {
  const doc = kind.document_id ? await documentById(ctx.db, kind.document_id) : undefined;
  const head = doc ? await headVersion(ctx.db, doc) : undefined;
  if (!doc || !head) throw new HttpError(409, `kind ${kind.address}'s document is gone`);
  const text = parseDocument(head.yaml);
  const block = text.get('kind');
  if (!isMap(block)) throw new HttpError(409, `kind ${kind.address}'s document has no kind block`);
  setView(text, kind, w);
  block.set('lifecycle', WORKFLOW_VIEW);
  const restate = restateOf(kind, w, mapping);
  if (Object.keys(restate).length) block.set('restate', text.createNode(restate, { flow: true }));
  else block.delete('restate');
  const r = await saveDocument(ctx, {
    orgId: kind.org_id,
    workspaceId: kind.workspace_id,
    documentId: doc.id,
    yaml: text.toString(),
    expectedVersionId: head.id,
    message: `the tracker's workflow as ${kind.address}'s lifecycle: ${w.states.length} states`,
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
