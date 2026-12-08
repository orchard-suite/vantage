/**
 * Kinds (VAN-3015, VAN-3025). A kind is a document with a kind block, and
 * its lifecycle is a view of kind `lifecycle` in it, or the one its base
 * follows: a shipped kind, or another kind whose chain of bases ends at
 * one. Saving the document registers the kind in the same transaction as
 * the version (`register.ts`), so a kind the hub enforces is always one a
 * document says. Nothing here runs because an item moved.
 */
import { byId, once } from '../load/loader.ts';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { BASE_KINDS, BUILT_IN_ROLES, parseDocumentText, type BaseKind, type Document, type KindLabel, type LifecycleMove, type LifecycleState, type StateClass } from '@vantage/model';
import type { Db } from '../db/db.ts';
import { maybe } from '../db/db.ts';
import { badRequest } from '../http.ts';
import { LINK_RELS } from './state.ts';
import { ONE_PER_SPACE } from './kind-words.ts';
import { laySteps, type SomeLevels } from './steps.ts';

/** A kind as the hub enforces it: the kind block with its base laid under it and its lifecycle read out of the view. */
export interface KindDef {
  readonly prefix: string;
  readonly name: string;
  /** What it builds on, as its file names it: a shipped kind, or another kind's prefix (VAN-3025). */
  readonly base?: string;
  /** The shipped kind its chain of bases ends at; absent for a kind that builds on none. */
  readonly root?: BaseKind;
  /** The system that keeps the content; absent when the hub does, and then an item has a body. */
  readonly owner?: string;
  readonly labels: readonly KindLabel[];
  readonly roles: Readonly<Record<string, readonly string[]>>;
  readonly parts: readonly string[];
  /** Where the lifecycle is drawn: a view in the kind's document, a shipped kind's, or the document of the kind it builds on. */
  readonly drawnIn: { readonly view: string; readonly shipped?: BaseKind; readonly kind?: string };
  readonly states: readonly LifecycleState[];
  readonly moves: readonly LifecycleMove[];
  /** Its lifecycle binds the kinds built on it (VAN-3071): they keep its states, classes, gates, and proof moves. */
  readonly binding?: true;
  /** An open item with no event for this many days is stale (VAN-3071). */
  readonly staleDays?: number;
  /** Each old state the lifecycle no longer draws, to the state its items take when the kind is saved (VAN-3071). */
  readonly restate?: Readonly<Record<string, string>>;
  /** Each old label the kind no longer has, to the label its items' value moves to, or `drop` (VAN-3085). */
  readonly relabel?: Readonly<Record<string, string>>;
  /** A goal kind's own settings (VAN-3108), laid over its base's; the hub's defaults fill what neither names. */
  readonly goals?: GoalKindSettings;
  /** Who does each step of its work (VAN-3135), at the stricter of its own and its base's levels; the space's setting lays over it the same way. */
  readonly steps?: SomeLevels;
}

/** What a goal kind may tailor (VAN-3108): its review categories, whether personal goals roll up into it, and its review months. */
export interface GoalKindSettings {
  readonly categories?: readonly string[];
  readonly contributors?: boolean;
  readonly reviews?: { readonly mid?: number; readonly end?: number };
}

export interface KindRow {
  readonly id: string;
  readonly org_id: string;
  readonly workspace_id: string;
  readonly document_id: string;
  readonly prefix: string;
  readonly name: string;
  readonly definition: KindDef;
  readonly version_id: string;
  readonly next_number: number;
}

export const SHIPPED_DIR = join(import.meta.dir, '..', '..', 'kinds');

const shippedCache = new Map<BaseKind, Document>();

/** A kind the hub ships, as its file says. */
export function shippedKind(base: BaseKind): Document {
  const hit = shippedCache.get(base);
  if (hit) return hit;
  const parsed = parseDocumentText(readFileSync(join(SHIPPED_DIR, `${base}.vantage.yaml`), 'utf8'), `${base}.vantage.yaml`);
  if (!parsed.document?.kind) throw new Error(`the shipped kind ${base} does not parse`);
  shippedCache.set(base, parsed.document);
  return parsed.document;
}

/** The text of a shipped kind's file, for an agent to read before it builds on one. */
export function shippedKindText(base: BaseKind): string {
  return readFileSync(join(SHIPPED_DIR, `${base}.vantage.yaml`), 'utf8');
}

function lifecycleOf(doc: Document, viewId: string): { states: LifecycleState[]; moves: LifecycleMove[]; binding: boolean } | undefined {
  const v = doc.views.find((x) => x.id === viewId);
  return v?.kind === 'lifecycle' ? { states: v.states, moves: v.moves, binding: !!v.binding } : undefined;
}

/** Whether a base names a kind the hub ships, not another kind's prefix. */
export function isShipped(base: string): base is BaseKind {
  return (BASE_KINDS as readonly string[]).includes(base);
}

/** The shipped kind a kind's chain ends at; a definition saved before chains carried it names a shipped base itself. */
export function rootOf(def: Pick<KindDef, 'base' | 'root'>): BaseKind | undefined {
  return def.root ?? (def.base !== undefined && isShipped(def.base) ? def.base : undefined);
}

/** The job a kind does, when a space keeps one kind for it. */
export function jobOf(def: Pick<KindDef, 'base' | 'root'>): BaseKind | undefined {
  const root = rootOf(def);
  return root !== undefined && ONE_PER_SPACE[root] !== undefined ? root : undefined;
}

/** The two days every kind carries (VAN-3140): `start`, before which an item waits on the date, and `due`, after which an open one is overdue. */
export const DAY_LABELS: readonly KindLabel[] = [
  { name: 'start', type: 'date', title: 'Starts' },
  { name: 'due', type: 'date', title: 'Due' },
];

const shippedDefs = new Map<BaseKind, KindDef>();

/** A shipped kind as the hub enforces it. */
export function shippedDef(base: BaseKind): KindDef {
  let def = shippedDefs.get(base);
  if (!def) {
    def = kindOf(shippedKind(base))!;
    shippedDefs.set(base, def);
  }
  return def;
}

/**
 * The kind a document defines, with its base laid under it, or undefined
 * when it has no kind block. A base that is another kind's prefix comes in
 * as `built`, that kind as the hub already enforces it; a shipped base is
 * read here. Throws a 400 naming what is wrong: a move that names a role
 * nobody declared, a need on a label the kind lacks.
 */
export function kindOf(doc: Document, built?: KindDef): KindDef | undefined {
  const k = doc.kind;
  if (!k) return undefined;
  const base = k.base === undefined ? undefined : isShipped(k.base) ? shippedDef(k.base) : built;
  if (k.base !== undefined && !base) throw badRequest(`kind ${k.prefix} builds on ${k.base}, which is neither a shipped kind (${BASE_KINDS.join(', ')}) nor a kind the hub has`);
  const own = k.lifecycle ? lifecycleOf(doc, k.lifecycle) : undefined;
  if (k.lifecycle && !own) throw badRequest(`kind ${k.prefix} follows ${k.lifecycle}, which is not a lifecycle view in its file`);
  if (!own && !base) throw badRequest(`kind ${k.prefix} names no lifecycle; name a lifecycle view with lifecycle: <view id>, or build on a shipped kind with base: work-item`);
  // A kind adds its labels, roles, and parts to its base's; a label or a role it names again takes the base's place.
  const ownLabels = k.labels ?? [];
  const laid = [...(base?.labels ?? []).filter((b) => !ownLabels.some((l) => l.name === b.name)), ...ownLabels];
  // Every item carries the day it starts and the day it is due (VAN-3140), whether or not its kind names them.
  const labels = [...laid, ...DAY_LABELS.filter((d) => !laid.some((l) => l.name === d.name))];
  const roles = { ...(base?.roles ?? {}), ...(k.roles ?? {}) };
  const parts = [...new Set([...(base?.parts ?? []), ...(k.parts ?? [])])];
  // A shipped kind may itself build on another, as the delivery paths build on roadmap-item: the root is where the chain ends.
  const root = k.base === undefined ? undefined : isShipped(k.base) ? (base?.root ?? k.base) : base?.root;
  const drawnIn: KindDef['drawnIn'] = own
    ? { view: k.lifecycle! }
    : isShipped(k.base!)
      ? { view: base!.drawnIn.view, shipped: k.base }
      : base!.drawnIn.shipped || base!.drawnIn.kind
        ? base!.drawnIn
        : { view: base!.drawnIn.view, kind: base!.prefix };
  const staleDays = k.stale_days ?? base?.staleDays;
  if (k.goals && root !== 'goal') throw badRequest(`kind ${k.prefix} has a goals block, which only a kind built on goal takes (guide#goals)`);
  const goals = layGoals(base?.goals, k.goals);
  // A kind may turn a step up from its base's level, never down (VAN-3135).
  const steps = laySteps(base?.steps, k.steps);
  const def: KindDef = {
    prefix: k.prefix,
    name: k.name,
    ...(k.base ? { base: k.base } : {}),
    ...(root ? { root } : {}),
    ...(k.owner ? { owner: k.owner } : {}),
    labels,
    roles,
    parts,
    drawnIn,
    states: own?.states ?? base!.states,
    moves: own?.moves ?? base!.moves,
    ...(base?.binding || own?.binding ? { binding: true as const } : {}),
    ...(staleDays !== undefined ? { staleDays } : {}),
    ...(k.restate && Object.keys(k.restate).length ? { restate: k.restate } : {}),
    ...(k.relabel && Object.keys(k.relabel).length ? { relabel: k.relabel } : {}),
    ...(goals ? { goals } : {}),
    ...(steps ? { steps } : {}),
  };
  checkKind(def);
  // A kind that draws its own lifecycle over a binding one keeps what binds it.
  if (own && base?.binding) checkBinding(def, base);
  checkRestate(def);
  checkRelabel(def);
  return def;
}

/** A kind's goals block laid over its base's: each setting it names takes the base's place. */
function layGoals(base: GoalKindSettings | undefined, own: NonNullable<Document['kind']>['goals']): GoalKindSettings | undefined {
  if (!base && !own) return undefined;
  const categories = own?.categories ?? base?.categories;
  const contributors = own?.contributors ?? base?.contributors;
  const mid = own?.reviews?.mid ?? base?.reviews?.mid;
  const end = own?.reviews?.end ?? base?.reviews?.end;
  const reviews = { ...(mid !== undefined ? { mid } : {}), ...(end !== undefined ? { end } : {}) };
  return { ...(categories ? { categories } : {}), ...(contributors !== undefined ? { contributors } : {}), ...(Object.keys(reviews).length ? { reviews } : {}) };
}

/** What a move keeps from its gate: an approval, people only, an independent review, and proof. */
const GATES = ['approval', 'people', 'independent', 'proof', 'plan', 'check'] as const;
type Gate = (typeof GATES)[number];

function gatesOf(m: LifecycleMove): Gate[] {
  return GATES.filter((g) => (g === 'proof' ? (m.who ?? []).includes('proof') : g === 'plan' || g === 'check' ? m.step === g : !!m[g]));
}

const gateWords: Record<Gate, string> = { approval: 'approval: true', people: 'people: true', independent: 'independent: true', proof: 'who: [proof]', plan: 'step: plan', check: 'step: check' };

/**
 * Whether a kind keeps the binding lifecycle it builds on (VAN-3071). It
 * keeps every state but an optional one, with its class. It keeps every
 * move of the base between the states it keeps, with each gate the move
 * carries. Every move into a state the base enters only through a gate
 * carries that gate, so no new arrow goes around it; a move out of a state
 * the base moves on only by proof is a proof move. Leaving an optional
 * state out joins each proof move into it to the proof moves out of it. It
 * may rename a state, narrow who makes a move, and add states and moves
 * that keep all of this. Throws a 400 naming the first thing it drops.
 */
export function checkBinding(def: KindDef, base: KindDef): void {
  const refuse = (what: string): never => {
    throw badRequest(`kind ${def.prefix} builds on ${base.prefix}, whose lifecycle is binding, and ${what}; a kind on it may leave out an optional state and rename a state, and keeps every class, gate, and proof move (guide#lifecycle-how-a-kind-of-item-moves)`);
  };
  const kept = (id: string): boolean => def.states.some((s) => s.id === id);
  for (const b of base.states) {
    const s = def.states.find((x) => x.id === b.id);
    if (!s && !b.optional) refuse(`it leaves out state ${b.id}, which is not optional`);
    if (s && s.class !== b.class) refuse(`its state ${b.id} is ${s.class}, where the base's is ${b.class}`);
  }
  const moveOf = (from: string, to: string): LifecycleMove | undefined => def.moves.find((m) => m.from === from && m.to === to);
  const keepsGates = (m: LifecycleMove, gates: readonly Gate[], what: string): void => {
    const own = gatesOf(m);
    const lost = gates.filter((g) => !own.includes(g));
    if (lost.length) refuse(`${what} drops ${lost.map((g) => gateWords[g]).join(' and ')}`);
    if (gates.includes('proof') && (m.who ?? []).some((w) => w !== 'proof')) refuse(`${what} is the hub's on proof, and names ${(m.who ?? []).filter((w) => w !== 'proof').join(', ')} too`);
  };
  for (const b of base.moves) {
    if (kept(b.from) && kept(b.to)) {
      const m = moveOf(b.from, b.to);
      if (!m) refuse(`it draws no move from ${b.from} to ${b.to}, which the base draws`);
      keepsGates(m!, gatesOf(b), `its move from ${b.from} to ${b.to}`);
      continue;
    }
    // An optional state left out: each proof move into it joins the proof moves out of it.
    if (kept(b.from) && !kept(b.to) && gatesOf(b).includes('proof')) {
      for (const out of base.moves.filter((x) => x.from === b.to && kept(x.to) && gatesOf(x).includes('proof'))) {
        const m = moveOf(b.from, out.to);
        if (!m) refuse(`it leaves out ${b.to} and draws no proof move from ${b.from} to ${out.to} in its place`);
        keepsGates(m!, ['proof'], `its move from ${b.from} to ${out.to}`);
      }
    }
  }
  for (const b of base.states.filter((x) => kept(x.id))) {
    const into = base.moves.filter((m) => m.to === b.id);
    const shared = GATES.filter((g) => into.length > 0 && into.every((m) => gatesOf(m).includes(g)));
    for (const m of def.moves.filter((x) => x.to === b.id)) keepsGates(m, shared, `its move from ${m.from} to ${b.id}, a state the base enters only through ${shared.map((g) => gateWords[g]).join(' and ')},`);
    const out = base.moves.filter((m) => m.from === b.id);
    if (out.length && out.every((m) => gatesOf(m).includes('proof'))) {
      for (const m of def.moves.filter((x) => x.from === b.id)) keepsGates(m, ['proof'], `its move from ${b.id} to ${m.to}, out of a state only proof moves on,`);
    }
  }
}

/** A restate map names old states the lifecycle no longer draws, each to a state it does. */
function checkRestate(def: KindDef): void {
  for (const [from, to] of Object.entries(def.restate ?? {})) {
    if (def.states.some((s) => s.id === from)) throw badRequest(`kind ${def.prefix} restates ${from}, which its lifecycle still draws; restate only a state it no longer draws`);
    if (!def.states.some((s) => s.id === to)) throw badRequest(`kind ${def.prefix} restates ${from} to ${to}, which its lifecycle does not draw; its states: ${def.states.map((s) => s.id).join(', ')}`);
  }
}

/** The word a relabel map uses to take a label off its items. */
export const DROP = 'drop';

/** A relabel map names old labels the kind no longer has, each to a label it has, or to drop. */
function checkRelabel(def: KindDef): void {
  for (const [from, to] of Object.entries(def.relabel ?? {})) {
    if (def.labels.some((l) => l.name === from)) throw badRequest(`kind ${def.prefix} relabels ${from}, which it still has; relabel only a label it no longer has`);
    if (to !== DROP && !def.labels.some((l) => l.name === to)) throw badRequest(`kind ${def.prefix} relabels ${from} to ${to}, which it does not have; name one of its labels (${def.labels.map((l) => l.name).join(', ') || 'none'}), or ${DROP}`);
  }
}

function checkKind(def: KindDef): void {
  const labels = new Set(def.labels.map((l) => l.name));
  for (const l of def.labels) {
    if (l.type === 'choice' && !l.choices?.length) throw badRequest(`label ${l.name} is a choice and names no choices`);
    if (l.type !== 'choice' && l.choices) throw badRequest(`label ${l.name} is a ${l.type}; only a choice names choices`);
    if (l.type !== 'number' && (l.min !== undefined || l.max !== undefined)) throw badRequest(`label ${l.name} is a ${l.type}; only a number has a min and a max`);
  }
  if (labels.size !== def.labels.length) throw badRequest(`kind ${def.prefix} names a label twice`);
  for (const m of def.moves) {
    for (const w of m.who ?? []) {
      if (!BUILT_IN_ROLES.includes(w) && !(w in def.roles)) throw badRequest(`the move from ${m.from} to ${m.to} names role ${w}, which kind ${def.prefix} does not declare; declare it under kind.roles, or use author, holder, or asker`);
    }
    for (const n of (m.needs ?? []).flatMap((x) => x.split('|'))) {
      if (n.startsWith('label:') && !labels.has(n.slice(6))) throw badRequest(`the move from ${m.from} to ${m.to} needs label ${n.slice(6)}, which kind ${def.prefix} does not have`);
      if (n.startsWith('link:') && !(LINK_RELS as readonly string[]).includes(n.slice(5))) throw badRequest(`the move from ${m.from} to ${m.to} needs a ${n.slice(5)} link, and a link is one of ${LINK_RELS.join(', ')}`);
    }
    for (const [name, values] of typeof m.people === 'object' ? Object.entries(m.people) : []) {
      const label = def.labels.find((l) => l.name === name);
      if (!label) throw badRequest(`the move from ${m.from} to ${m.to} is for people where label ${name} says so, which kind ${def.prefix} does not have`);
      const stray = values.filter((v) => label.choices && !label.choices.includes(v));
      if (stray.length) throw badRequest(`the move from ${m.from} to ${m.to} names ${stray.join(', ')} for label ${name}, whose choices are ${label.choices!.join(', ')}`);
    }
  }
  // A stage is reached only by the hub, on its evidence (VAN-3059): a state that names evidence needs a proof move into it.
  for (const st of def.states) {
    if (st.evidence?.length && !def.moves.some((m) => m.to === st.id && (m.who ?? []).includes('proof'))) throw badRequest(`state ${st.id} names evidence, and no proof move enters it; draw a move to ${st.id} with who: [proof], or take its evidence off`);
    if (st.evidence?.length && def.moves.some((m) => m.to === st.id && m.approval)) throw badRequest(`state ${st.id} names evidence and an approval enters it; a stage is reached on evidence, a gate by a person, so draw the gate as a state of its own`);
  }
  for (const [role, who] of Object.entries(def.roles)) {
    if (BUILT_IN_ROLES.includes(role)) throw badRequest(`${role} is a role every kind has; name a role of your own`);
    for (const w of who) if (!w.startsWith('team:') && !w.includes('@')) throw badRequest(`role ${role} names ${w}; name a person by email or a team as team:<slug>`);
  }
}

/** Where an item starts: the first state the lifecycle draws. */
export function startState(def: KindDef): LifecycleState {
  return def.states[0]!;
}

export function stateOf(def: KindDef, id: string): LifecycleState | undefined {
  return def.states.find((s) => s.id === id);
}

export function classOf(def: KindDef, id: string): StateClass | undefined {
  return stateOf(def, id)?.class;
}

/** A move that takes work back, to a state its lifecycle lists before its own (a reshape, a reopen, a send back): a person may make one, and nothing waits on them to (VANR-398). */
export function takesBack(def: KindDef, move: { readonly from: string; readonly to: string }): boolean {
  const at = (id: string): number => def.states.findIndex((st) => st.id === id);
  return at(move.to) < at(move.from);
}

export async function kindByPrefix(db: Db, orgId: string, prefix: string): Promise<KindRow | undefined> {
  return once(`kind:prefix\n${orgId}\n${prefix.toUpperCase()}`, ['item_kinds'], () => maybe<KindRow>(db, 'select * from item_kinds where org_id = $1 and prefix = $2', [orgId, prefix.toUpperCase()]));
}

/** The kind a document defines, when it defines one. */
export async function kindOfDocument(db: Db, documentId: string): Promise<KindRow | undefined> {
  return maybe<KindRow>(db, 'select * from item_kinds where document_id = $1', [documentId]);
}

export async function kindById(db: Db, id: string): Promise<KindRow | undefined> {
  return byId('kind', id, ['item_kinds'], async (ids) => new Map((await db.query<KindRow>('select * from item_kinds where id = any($1::text[])', [[...ids]])).map((k) => [k.id, k])));
}

export async function kindsIn(db: Db, orgId: string, workspaceIds: readonly string[]): Promise<KindRow[]> {
  const ids = [...new Set(workspaceIds)].sort();
  return [...(await once(`kinds\n${orgId}\n${ids.join(',')}`, ['item_kinds'], () => db.query<KindRow>('select * from item_kinds where org_id = $1 and workspace_id = any($2::text[]) order by prefix', [orgId, ids])))];
}

/** The one kind a space keeps for a job (VAN-3103), by the space's slug or id, or undefined when the space has none. */
export async function jobKindOf(db: Db, orgId: string, space: { readonly slug: string } | { readonly id: string }, job: BaseKind): Promise<KindRow | undefined> {
  const [col, value] = 'slug' in space ? ['w.slug', space.slug] : ['w.id', space.id];
  const rows = await db.query<KindRow>(`select k.* from item_kinds k join workspaces w on w.id = k.workspace_id where k.org_id = $1 and ${col} = $2 and w.disabled_at is null order by k.prefix`, [orgId, value]);
  return rows.find((k) => jobOf(k.definition) === job);
}

/** Whether a prefix is taken in the organization by a registry or a kind other than `except`. */
export async function prefixTaken(db: Db, orgId: string, prefix: string, except?: { kindDocument?: string }): Promise<'registry' | 'kind' | undefined> {
  if (await maybe(db, 'select 1 as x from decision_registries where org_id = $1 and prefix = $2', [orgId, prefix])) return 'registry';
  const k = await maybe<{ document_id: string }>(db, 'select document_id from item_kinds where org_id = $1 and prefix = $2', [orgId, prefix]);
  if (k && k.document_id !== except?.kindDocument) return 'kind';
  return undefined;
}
