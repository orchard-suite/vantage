/**
 * Kinds (VAN-3015, VAN-3025). A kind is a document with a kind block, and
 * its lifecycle is a view of kind `lifecycle` in it, or the one its base
 * follows: a shipped kind, or another kind whose chain of bases ends at
 * one. Saving the document registers the kind in the same transaction as
 * the version (`register.ts`), so a kind the hub enforces is always one a
 * document says. Nothing here runs because an item moved.
 */
import { byId, once } from '../load/loader.ts';
import { kinds, requestOrg, spaces } from '../shared/facts.ts';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { BASE_KINDS, BUILT_IN_ROLES, parseDocumentText, type BaseKind, type CheckpointBlock, type Document, type KindCheck, type KindLabel, type KindRule, type LifecycleMove, type LifecycleState, type ProofAct, type StateClass } from '@vantage/model';
import type { Db } from '../db/db.ts';
import { maybe } from '../db/db.ts';
import { badRequest } from '../http.ts';
import { applyChanges, withFree } from './kind-changes.ts';
import { wholeOf } from './kind-whole.ts';
import { LINK_RELS, LIST_SEPARATOR } from './state.ts';
import { ONE_PER_SPACE } from './kind-words.ts';
import { layRules } from './rules.ts';
import { laySteps, type KindMove, type SomeLevels } from './steps.ts';
import { byPeople, drawnMoves, withProof } from './proof-shows.ts';
import { checkTypes, layTypes, typeLabel, type RequestType } from './request-types.ts';
import { scaledRoot, withScale } from './size-scale.ts';
import { checkMoveFields } from './move-form.ts';

/** A kind as the hub enforces it: the kind block with its base laid under it and its lifecycle read out of the view. */
export interface KindDef {
  readonly name: string;
  /** What it builds on, as its file names it: a shipped kind, or another kind by its address (VAN-3025, VAN-3144). */
  readonly base?: string;
  /** The kind `base` names, by id, when it is no shipped kind: a name may change, an id never does. */
  readonly baseId?: string;
  /** The shipped kind its chain of bases ends at; absent for a kind that builds on none. */
  readonly root?: BaseKind;
  /** The first shipped kind down its chain of bases, whatever the kinds between change: `people-work`, whose own chain ends at `work-item`. */
  readonly stands?: BaseKind;
  /** The system that keeps the content; absent when the hub does, and then an item has a body. */
  readonly owner?: string;
  readonly labels: readonly KindLabel[];
  readonly roles: Readonly<Record<string, readonly string[]>>;
  /** The kinds whose items may be parts of one of these, as its file and its base's name them. */
  readonly parts: readonly string[];
  /** Those kinds by id, as far as the hub has them: what every rule about parts reads. Registration fills it. */
  readonly partIds: readonly string[];
  /** Where the lifecycle is drawn: a view in the kind's document, a shipped kind's, or the document of the kind it builds on. `changed` is a kind that lays changes of its own over what its base draws there (VAN-3179). */
  readonly drawnIn: { readonly view: string; readonly shipped?: BaseKind; readonly kind?: string; readonly changed?: true };
  readonly states: readonly LifecycleState[];
  readonly moves: readonly KindMove[];
  /** Its lifecycle binds the kinds built on it (VAN-3071): they keep its states, classes, gates, and proof moves. */
  readonly binding?: true;
  /** Any card goes anywhere (VAN-3154): `moves` holds a free move, marked `free`, for every pair the lifecycle draws none for. */
  readonly free?: true;
  /** An open item with no activity for this many days is quiet (VAN-3071): for a mirrored item, none in its tracker. */
  readonly staleDays?: number;
  /** Each old state the lifecycle no longer draws, to the state its items take when the kind is saved (VAN-3071). */
  readonly restate?: Readonly<Record<string, string>>;
  /** Each old label the kind no longer has, to the label its items' value moves to, or `drop` (VAN-3085). */
  readonly relabel?: Readonly<Record<string, string>>;
  /** The types of request it takes, on a kind built on request (VAN-3155): its own list, or its base's. */
  readonly types?: readonly RequestType[];
  /** A goal kind's own settings (VAN-3108), laid over its base's; the hub's defaults fill what neither names. */
  readonly goals?: GoalKindSettings;
  /** Who does each step of its work (VAN-3135), at the stricter of its own and its base's levels; the space's setting lays over it the same way. */
  readonly steps?: SomeLevels;
  /** How this program does each step it gives Sprout (VAN-5043 point 7), by state id, laid over its base's. */
  readonly stepRules?: Readonly<Record<string, string>>;
  /** The agent template Start runs an item of this kind on when its person picks none: the program's default (ORC-0077 point 10). */
  readonly template?: string;
  /** Where a builder of the kind's work makes things happen to prove it: the program's own safe place (VAN-3131). */
  readonly safePlace?: string;
  /** The list is finished: its items stay, and it takes no new one. */
  readonly closed?: true;
  /** Named checks a stage's evidence may name (VAN-3063), laid over its base's. */
  readonly checks?: Readonly<Record<string, KindCheck>>;
  /** What the hub does by itself for its items (VAN-3176), laid over its base's by id. */
  readonly rules?: readonly KindRule[];
  /** Proof is shown beside its items and moves none of them (VAN-3170); absent, proof moves them as its lifecycle draws. */
  readonly proof?: 'shows';
  /** While proof only shows: the moves as its lifecycle draws them, where `moves` differs. A kind built on it, and the kind once moving is on, take these. */
  readonly drawn?: readonly LifecycleMove[];
  /** On a list the hub ships, which has no file to say it: what its owner chose its proof does. */
  readonly chosen?: ProofAct;
  /** When its owner turned moving on (VAN-3170): proof from before then moves nothing. Registration keeps it. */
  readonly movesSince?: string;
}

/** What a goal kind may tailor (VAN-3108, VAN-3161, VAN-5054): its review categories, whether personal goals roll up into it, its words for a goal by shape, and its checkpoints, or the review months read as two of them. */
export interface GoalKindSettings {
  readonly categories?: readonly string[];
  readonly contributors?: boolean;
  readonly reviews?: { readonly mid?: number; readonly end?: number };
  /** What it calls a goal by its shape (VAN-5054): one with child goals, and one with a measure and none. */
  readonly words?: { readonly parent?: string; readonly leaf?: string };
  readonly checkpoints?: readonly CheckpointBlock[];
}

export interface KindRow {
  readonly id: string;
  readonly org_id: string;
  readonly workspace_id: string;
  /** The document that defines it; null for a list the hub ships (`builtin`). */
  readonly document_id: string | null;
  /** Its name in the hub (VAN-3144): its space's slug and its document's, `shop/work`. */
  readonly address: string;
  readonly name: string;
  readonly definition: KindDef;
  readonly version_id: string;
  /** The series its items number in, while it keeps one of its own: it mirrors a tracker, or its items have not moved to their space's code. */
  readonly series_id: string | null;
  /** The shipped kind a list with no document is. */
  readonly builtin: BaseKind | null;
  /** Every address it had before, and that of each kind whose items it took: each still names it, until another kind takes it. */
  readonly was: readonly string[];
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

/** Whether a base names a kind the hub ships, not another kind. */
export function isShipped(base: string): base is BaseKind {
  return (BASE_KINDS as readonly string[]).includes(base);
}

/** The shipped kind a kind's chain ends at; a definition saved before chains carried it names a shipped base itself. */
export function rootOf(def: Pick<KindDef, 'base' | 'root'>): BaseKind | undefined {
  return def.root ?? (def.base !== undefined && isShipped(def.base) ? def.base : undefined);
}

/** Whether a list still takes new items: one its owner closed does not, and neither does the old orders list (VAN-3211). */
export const takesNew = (def: Pick<KindDef, 'base' | 'root' | 'closed'>): boolean => !def.closed && rootOf(def) !== 'order';

/** The first shipped kind down a kind's chain of bases; a definition saved before it carried one says it by its base or by where its steps are drawn. */
export function standsOn(def: Pick<KindDef, 'base' | 'stands' | 'drawnIn'>): BaseKind | undefined {
  return def.stands ?? (def.base !== undefined && isShipped(def.base) ? def.base : def.drawnIn.shipped);
}

/** Whether a kind's items line up as epics and their parts: the program's order of its epics (VAN-3211). */
export const linesUp = (def: Pick<KindDef, 'base' | 'root'>): boolean => rootOf(def) === 'roadmap-item';

/** The same, in SQL, for a kind row `k`. */
export const LINES_UP = "k.root = 'roadmap-item'";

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
    def = kindOf(shippedKind(base), undefined, base)!;
    shippedDefs.set(base, def);
  }
  return def;
}

/**
 * The kind a document defines, with its base laid under it, or undefined
 * when it has no kind block. A base that is another kind comes in
 * as `built`, that kind as the hub already enforces it; a shipped base is
 * read here. Throws a 400 naming what is wrong: a move that names a role
 * nobody declared, a need on a label the kind lacks.
 */
export function kindOf(doc: Document, built?: KindDef, shipped?: BaseKind): KindDef | undefined {
  const k = doc.kind;
  if (!k) return undefined;
  const base = k.base === undefined ? undefined : isShipped(k.base) ? shippedDef(k.base) : built;
  if (k.base !== undefined && !base) throw badRequest(`kind ${k.name} builds on ${k.base}, which is neither a shipped kind (${BASE_KINDS.join(', ')}) nor a kind the hub has`);
  if (k.changes && !k.base) throw badRequest(`kind ${k.name} changes a base's lifecycle and names no base; name one, or draw its own lifecycle view and name it with lifecycle: <view id>`);
  if (k.changes && k.lifecycle) throw badRequest(`kind ${k.name} names both a lifecycle and changes; a kind with a base names only what it changes, so take lifecycle out`);
  const whole = wholeOf(doc);
  // A kind's changes lay over its base as the base is now, so a fix to the base reaches the steps it left alone (VAN-3179 point 3).
  const own = k.changes ? applyChanges(k.name, k.changes, base!) : whole;
  if (k.lifecycle && !whole) throw badRequest(`kind ${k.name} follows ${k.lifecycle}, which is not a lifecycle view in its file`);
  if (!own && !base) throw badRequest(`kind ${k.name} names no lifecycle; name a lifecycle view with lifecycle: <view id>, or build on a shipped kind with base: work-item`);
  // A kind adds its labels, roles, and parts to its base's; a label or a role it names again takes the base's place, and a label the base requires stays required.
  // The horizon is worked out from plans and is never a label (VAN-3211): a kind that still names one drops it.
  const ownLabels = (k.labels ?? []).filter((l) => l.name !== 'horizon').map((l) => (!l.required && base?.labels.some((b) => b.name === l.name && b.type === l.type && b.required) ? { ...l, required: true as const } : l));
  const merged = [...(base?.labels ?? []).filter((b) => !ownLabels.some((l) => l.name === b.name)), ...ownLabels];
  const roles = { ...(base?.roles ?? {}), ...(k.roles ?? {}) };
  const parts = [...new Set([...(base?.parts ?? []), ...(k.parts ?? [])])];
  // A shipped kind may itself build on another, as the delivery paths build on roadmap-item: the root is where the chain ends.
  const root = k.base === undefined ? undefined : isShipped(k.base) ? (base?.root ?? k.base) : base?.root;
  const stands = k.base === undefined ? undefined : isShipped(k.base) ? k.base : standsOn(base!);
  const types = layTypes(k, root ?? shipped, base?.types);
  const laid = k.types ? typeLabel(merged, types!) : merged;
  // Every item carries the day it starts and the day it is due (VAN-3140), whether or not its kind names them.
  const labels = [...laid, ...DAY_LABELS.filter((d) => !laid.some((l) => l.name === d.name))];
  const drawnIn: KindDef['drawnIn'] = whole ? { view: k.lifecycle! } : { ...followed(k.base!, base!), ...(k.changes ? { changed: true as const } : {}) };
  // Agent work sizes on one scale of agent time, whatever sizes the kind names (VAN-3174); people work keeps its own.
  const sized = scaledRoot(root, (shipped ?? stands) === 'people-work') ? withScale(labels) : labels;
  const staleDays = k.stale_days ?? base?.staleDays;
  const template = k.template ?? base?.template;
  const safePlace = k.safe_place ?? base?.safePlace;
  const rules = layRules(base?.rules, k.rules);
  const checks = { ...(base?.checks ?? {}), ...(k.checks ?? {}) };
  if (k.goals && root !== 'goal') throw badRequest(`kind ${k.name} has a goals block, which only a kind built on goal takes (guide#goals)`);
  const goals = layGoals(base?.goals, k.goals);
  // A kind may turn a step up from its base's level, never down (VAN-3135).
  const steps = laySteps(base?.steps, k.steps);
  // A kind's word on Sprout's work at a step lays over the step it keeps: its button, and how the program does it (VAN-5043 point 7).
  const kept = own?.states ?? base!.states;
  for (const id of Object.keys(k.sprout ?? {})) if (!kept.some((x) => x.id === id)) throw badRequest(`kind ${k.name} sets Sprout's work at ${id}, a state its lifecycle does not draw; its states: ${kept.map((x) => x.id).join(', ')}`);
  const states = k.sprout ? kept.map((x) => (k.sprout?.[x.id]?.button ? { ...x, sprout: k.sprout[x.id]!.button } : x)) : kept;
  const stepRules = { ...(base?.stepRules ?? {}), ...Object.fromEntries(Object.entries(k.sprout ?? {}).flatMap(([id, w]) => (w.instructions ? [[id, w.instructions]] : []))) };
  const def: KindDef = {
    name: k.name,
    ...(k.base ? { base: k.base } : {}),
    ...(root ? { root } : {}),
    ...(stands ? { stands } : {}),
    ...(k.owner ? { owner: k.owner } : {}),
    labels: sized,
    roles,
    parts,
    partIds: base?.partIds ?? [],
    drawnIn,
    states,
    moves: [...(own ? (whole?.free ? withFree(whole.states, whole.moves) : own.moves) : drawnMoves(base!))],
    ...(base?.binding || own?.binding ? { binding: true as const } : {}),
    ...((own ? own.free : base?.free) ? { free: true as const } : {}),
    ...(staleDays !== undefined ? { staleDays } : {}),
    ...(k.restate && Object.keys(k.restate).length ? { restate: k.restate } : {}),
    ...(k.relabel && Object.keys(k.relabel).length ? { relabel: k.relabel } : {}),
    ...(types ? { types } : {}),
    ...(goals ? { goals } : {}),
    ...(steps ? { steps } : {}),
    ...(Object.keys(stepRules).length ? { stepRules } : {}),
    ...(template ? { template } : {}),
    ...(safePlace ? { safePlace } : {}),
    ...(k.closed ? { closed: true as const } : {}),
    ...(Object.keys(checks).length ? { checks } : {}),
    ...(rules.length ? { rules } : {}),
  };
  checkKind(def);
  if (k.types) checkTypes(def);
  const laidOut = { ...def, moves: checkMoveFields(def) };
  // A kind that draws its own lifecycle over a binding one keeps what binds it.
  if (own && base?.binding) checkBinding(def, { ...base, moves: drawnMoves(base) });
  checkRestate(def);
  checkRelabel(def);
  // Steps of its own that give proof a move say it moves, whatever its base says (VAN-3170); a move it leaves as its base has it says nothing.
  const proof = k.proof ?? ((k.changes ? k.changes.moves : own?.moves)?.some((m) => m.who?.includes('proof')) ? undefined : base?.proof);
  return proof === 'shows' ? byPeople(laidOut) : laidOut;
}

/** Where a kind that draws no lifecycle of its own finds its base's: the shipped kind's, the kind its base follows, or its base, when that draws or changes one. */
function followed(name: string, base: KindDef): KindDef['drawnIn'] {
  if (isShipped(name)) return { view: base.drawnIn.view, shipped: name };
  const { changed, ...at } = base.drawnIn;
  return !changed && (at.shipped || at.kind) ? at : { view: at.view, kind: name };
}

/** Whether a kind's steps are its own: a lifecycle it draws whole, or changes it makes to its base's. */
export const drawsSteps = (def: Pick<KindDef, 'drawnIn'>): boolean => !!def.drawnIn.changed || (!def.drawnIn.shipped && !def.drawnIn.kind);

/** A kind's goals block laid over its base's: each setting it names takes the base's place. */
function layGoals(base: GoalKindSettings | undefined, own: NonNullable<Document['kind']>['goals']): GoalKindSettings | undefined {
  if (!base && !own) return undefined;
  const categories = own?.categories ?? base?.categories;
  const contributors = own?.contributors ?? base?.contributors;
  const mid = own?.reviews?.mid ?? base?.reviews?.mid;
  const end = own?.reviews?.end ?? base?.reviews?.end;
  const reviews = { ...(mid !== undefined ? { mid } : {}), ...(end !== undefined ? { end } : {}) };
  const checkpoints = own?.checkpoints ?? base?.checkpoints;
  const parent = own?.words?.parent ?? base?.words?.parent;
  const leaf = own?.words?.leaf ?? base?.words?.leaf;
  const words = { ...(parent ? { parent } : {}), ...(leaf ? { leaf } : {}) };
  return { ...(categories ? { categories } : {}), ...(contributors !== undefined ? { contributors } : {}), ...(Object.keys(reviews).length ? { reviews } : {}), ...(Object.keys(words).length ? { words } : {}), ...(checkpoints ? { checkpoints } : {}) };
}

/** What a move keeps from its gate: an approval, people only, an independent review, and proof. */
const GATES = ['approval', 'people', 'agents', 'independent', 'proof', 'plan', 'check'] as const;
type Gate = (typeof GATES)[number];

function gatesOf(m: LifecycleMove): Gate[] {
  return GATES.filter((g) => (g === 'proof' ? (m.who ?? []).includes('proof') : g === 'plan' || g === 'check' ? m.step === g : !!m[g]));
}

const gateWords: Record<Gate, string> = { approval: 'approval: true', people: 'who: [people]', agents: 'who: [agents]', independent: 'independent: true', proof: 'who: [proof]', plan: 'step: plan', check: 'step: check' };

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
    throw badRequest(`kind ${def.name} builds on ${base.name}, whose lifecycle is binding, and ${what}; a kind on it may leave out an optional state and rename a state, and keeps every class, gate, and proof move (guide#lifecycle-how-a-kind-of-item-moves)`);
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
    if (def.states.some((s) => s.id === from)) throw badRequest(`kind ${def.name} restates ${from}, which its lifecycle still draws; restate only a state it no longer draws`);
    if (!def.states.some((s) => s.id === to)) throw badRequest(`kind ${def.name} restates ${from} to ${to}, which its lifecycle does not draw; its states: ${def.states.map((s) => s.id).join(', ')}`);
  }
}

/** The word a relabel map uses to take a label off its items. */
export const DROP = 'drop';

/** A relabel map names old labels the kind no longer has, each to a label it has, or to drop. */
function checkRelabel(def: KindDef): void {
  for (const [from, to] of Object.entries(def.relabel ?? {})) {
    if (def.labels.some((l) => l.name === from)) throw badRequest(`kind ${def.name} relabels ${from}, which it still has; relabel only a label it no longer has`);
    if (to !== DROP && !def.labels.some((l) => l.name === to)) throw badRequest(`kind ${def.name} relabels ${from} to ${to}, which it does not have; name one of its labels (${def.labels.map((l) => l.name).join(', ') || 'none'}), or ${DROP}`);
  }
}

function checkKind(def: KindDef): void {
  const labels = new Set(def.labels.map((l) => l.name));
  for (const l of def.labels) {
    if (l.type === 'choice' && !l.choices?.length) throw badRequest(`label ${l.name} is a choice and names no choices`);
    if (l.type !== 'choice' && l.choices) throw badRequest(`label ${l.name} is a ${l.type}; only a choice names choices`);
    if (l.type !== 'number' && (l.min !== undefined || l.max !== undefined)) throw badRequest(`label ${l.name} is a ${l.type}; only a number has a min and a max`);
    if (l.type !== 'choice' && l.several) throw badRequest(`label ${l.name} is a ${l.type}; only a choice holds several of its values`);
    const joined = l.several ? (l.choices ?? []).filter((v) => v.includes(LIST_SEPARATOR)) : [];
    if (joined.length) throw badRequest(`label ${l.name} holds several of its values joined by "${LIST_SEPARATOR}", so no choice may hold that: ${joined.join('; ')}`);
    if (l.type !== 'choice' && l.hints) throw badRequest(`label ${l.name} is a ${l.type}; only a choice names a hint for each value`);
    const stray = Object.keys(l.hints ?? {}).filter((v) => !l.choices?.includes(v));
    if (stray.length) throw badRequest(`label ${l.name} names hints for ${stray.join(', ')}, which are not its choices (${l.choices?.join(', ')})`);
  }
  if (labels.size !== def.labels.length) throw badRequest(`kind ${def.name} names a label twice`);
  for (const m of def.moves) {
    if (m.people && m.agents) throw badRequest(`the move from ${m.from} to ${m.to} is for people only and for agents only; name who: [people], who: [agents], or both for either`);
    for (const w of m.who ?? []) {
      if (!BUILT_IN_ROLES.includes(w) && !(w in def.roles)) throw badRequest(`the move from ${m.from} to ${m.to} names role ${w}, which kind ${def.name} does not declare; declare it under kind.roles, or use ${BUILT_IN_ROLES.join(', ')}`);
    }
    for (const n of (m.needs ?? []).flatMap((x) => x.split('|'))) {
      if (n.startsWith('label:') && !labels.has(n.slice(6))) throw badRequest(`the move from ${m.from} to ${m.to} needs label ${n.slice(6)}, which kind ${def.name} does not have`);
      if (n.startsWith('link:') && !(LINK_RELS as readonly string[]).includes(n.slice(5))) throw badRequest(`the move from ${m.from} to ${m.to} needs a ${n.slice(5)} link, and a link is one of ${LINK_RELS.join(', ')}`);
    }
    for (const [name, values] of typeof m.people === 'object' ? Object.entries(m.people) : []) {
      const label = def.labels.find((l) => l.name === name);
      if (!label) throw badRequest(`the move from ${m.from} to ${m.to} is for people where label ${name} says so, which kind ${def.name} does not have`);
      const stray = values.filter((v) => label.choices && !label.choices.includes(v));
      if (stray.length) throw badRequest(`the move from ${m.from} to ${m.to} names ${stray.join(', ')} for label ${name}, whose choices are ${label.choices!.join(', ')}`);
    }
  }
  // A stage is reached only by the hub, on its evidence (VAN-3059): a state that names evidence needs a proof move into it.
  for (const st of def.states) {
    if (st.evidence?.length && !def.moves.some((m) => m.to === st.id && (m.who ?? []).includes('proof'))) throw badRequest(`state ${st.id} names evidence, and no proof move enters it; draw a move to ${st.id} with who: [proof], or take its evidence off`);
    for (const e of st.evidence ?? []) if (e.check && !def.checks?.[e.check]) throw badRequest(`state ${st.id} names check ${e.check}, which kind ${def.name} does not declare; declare it under kind.checks (guide#checks), or take it off`);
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

/**
 * The kind a name means (VAN-3144): its address (`shop/bugs`), its list's
 * (`shop/work/bugs`), any address its document held before, or a code that
 * was once its prefix. A bare
 * name that is no such code is the kind's slug in `home`, a space's slug,
 * when the caller names one, or the kind's id.
 */
export async function kindNamed(db: Db, orgId: string, name: string, home?: string): Promise<KindRow | undefined> {
  // `shop:work` is an address as a URL's path segment carries it, and `shop/work/bugs` is its list as an agent reads it.
  const text = name
    .trim()
    .replace(/^([a-z0-9][a-z0-9-]*):([a-z0-9][a-z0-9-]*)$/, '$1/$2')
    .replace(/^([a-z0-9~][a-z0-9-]*)\/work\/([a-z0-9][a-z0-9-]*)$/, '$1/$2');
  if (!text) return undefined;
  return once(`kind:named\n${orgId}\n${home ?? ''}\n${text}`, ['item_kinds', 'key_codes', 'documents', 'workspaces'], async () => {
    if (text.includes('/')) return kindAt(db, orgId, text);
    const coded = (): Promise<KindRow | undefined> => maybe<KindRow>(db, 'select k.* from key_codes c join item_kinds k on k.id = c.kind_id where c.org_id = $1 and c.code = $2', [orgId, text.toUpperCase()]);
    const here = async (): Promise<KindRow | undefined> => (home ? kindAt(db, orgId, `${home}/${text.toLowerCase()}`) : undefined);
    // A name written as a code is read as one first; any other is the space's own kind first.
    const found = /^[A-Z][A-Z0-9]{1,11}$/.test(text) ? ((await coded()) ?? (await here())) : ((await here()) ?? (await coded()));
    return found ?? (await kinds(db, orgId)).byId.get(text);
  });
}

/** The kind at an address, or the one whose document held it before a rename or a move (VAN-3045). */
async function kindAt(db: Db, orgId: string, address: string): Promise<KindRow | undefined> {
  const { rows } = await kinds(db, orgId);
  const at = rows.find((k) => k.was.includes(address.toLowerCase())) ?? rows.find((k) => k.address === address.toLowerCase());
  if (at) return at;
  const [ws, doc] = address.toLowerCase().split('/');
  return maybe<KindRow>(
    db,
    `select k.* from workspaces w
       join things t on t.org_id = w.org_id and t.kind = 'document' and t.home_id = w.id and t.deleted_at is null
       join item_kinds k on k.document_id = t.id
      where w.org_id = $1 and w.slug = $2 and exists (select 1 from thing_aliases a where a.thing_id = t.id and a.kind = 'document' and a.name = $3)
     union all
     select k.* from thing_aliases a
       join item_kinds k on k.document_id = a.thing_id
       join things sp on sp.id = a.home_id and sp.kind = 'workspace'
      where a.org_id = $1 and a.kind = 'document' and a.name = $3
        and (sp.name = $2 or exists (select 1 from thing_aliases s where s.thing_id = sp.id and s.kind = 'workspace' and s.name = $2))
     limit 1`,
    [orgId, ws, doc],
  );
}

/** The kind a document defines, when it defines one. */
export async function kindOfDocument(db: Db, documentId: string): Promise<KindRow | undefined> {
  // A request acts on its own organization's documents, whose kinds its process holds.
  const org = requestOrg();
  if (org) return (await kinds(db, org)).rows.find((k) => k.document_id === documentId);
  return maybe<KindRow>(db, 'select * from item_kinds where document_id = $1', [documentId]);
}

export async function kindById(db: Db, id: string): Promise<KindRow | undefined> {
  // The request's own organization holds its kinds; any other is read by id.
  const org = requestOrg();
  const held = org ? (await kinds(db, org)).byId.get(id) : undefined;
  if (held) return held;
  return byId('kind', id, ['item_kinds'], async (ids) => new Map((await db.query<KindRow>('select * from item_kinds where id = any($1::text[])', [[...ids]])).map((k) => [k.id, k])));
}

export async function kindsIn(db: Db, orgId: string, workspaceIds: readonly string[]): Promise<KindRow[]> {
  const ids = new Set(workspaceIds);
  return (await kinds(db, orgId)).rows.filter((k) => ids.has(k.workspace_id));
}

/** The one kind a space keeps for a job (VAN-3103), by the space's slug or id, or undefined when the space has none. */
export async function jobKindOf(db: Db, orgId: string, space: { readonly slug: string } | { readonly id: string }, job: BaseKind): Promise<KindRow | undefined> {
  const held = await spaces(db, orgId);
  const named = 'slug' in space ? held.bySlug.get(space.slug) : held.byId.get(space.id);
  // An archived mirror's work is in its team's space (VAN-3209).
  const w = named?.folded_into ? held.byId.get(named.folded_into) : named;
  if (!w || w.disabled_at) return undefined;
  return (await kinds(db, orgId)).rows.find((k) => k.workspace_id === w.id && jobOf(k.definition) === job);
}

/** The kind's slug: the last step of its address, which names it in its space's lists (`shop/work/<slug>`). */
export function kindSlug(kind: Pick<KindRow, 'address'>): string {
  return kind.address.slice(kind.address.indexOf('/') + 1);
}

/** Whether a kind is on the base for people's work (VAN-3154), by itself or through the kinds it builds on. */
export const onPeopleWork = (def: Pick<KindDef, 'base' | 'stands' | 'drawnIn'>): boolean => standsOn(def) === 'people-work';

/** Whether a kind sizes its items on the one scale of agent time (VAN-3174). */
export const onScale = (def: Pick<KindDef, 'base' | 'root' | 'stands' | 'drawnIn'>): boolean => scaledRoot(rootOf(def), onPeopleWork(def));

/** What a kind calls an item's owner and its asker: Assignee and Reporter on the base for people's work, as a tracker says them (VAN-3154). */
export function roleWords(def: Pick<KindDef, 'base' | 'stands' | 'drawnIn'> | undefined): { readonly owner: string; readonly asker: string } {
  return def && onPeopleWork(def) ? { owner: 'Assignee', asker: 'Reporter' } : { owner: 'Owner', asker: 'Asker' };
}

/**
 * The kinds whose items may be parts of a kind's items, with the kind's
 * own where its items line up as epics and their parts: an epic is an item
 * of the roadmap kind with parts of the same kind (VAN-3211), so a roadmap
 * kind whose file forgets to list itself still takes them.
 */
export function partsOf(def: Pick<KindDef, 'base' | 'root'>, selfId: string, ids: Iterable<string>): string[] {
  const out = new Set(ids);
  if (linesUp(def)) out.add(selfId);
  return [...out];
}

/** A list the hub ships (VAN-3144), as it enforces it: the shipped kind under the list's own name, its parts read for the kind of that id, and its proof doing what its owner chose. */
export function builtinDef(base: BaseKind, name: string, id?: string, chosen?: ProofAct): KindDef {
  const shipped = shippedDef(base);
  const root = shipped.root ?? base;
  const def: KindDef = { ...shipped, name, base, root, stands: base, partIds: id ? partsOf({ base, root }, id, []) : [], drawnIn: { view: shipped.drawnIn.view, shipped: base } };
  // A built-in kind of agent work sizes on the scale as a kind built on its base does (VAN-3174).
  const sized = onScale(def) ? { ...def, labels: withScale(def.labels) } : def;
  return chosen ? { ...withProof(sized, chosen), chosen } : sized;
}

/** The ids of the kinds these names mean, in a space when a name is a bare slug; a name that means no kind is left out. */
export async function kindIds(db: Db, orgId: string, names: readonly string[], home?: string): Promise<string[]> {
  const out = new Set<string>();
  for (const n of names) {
    const k = await kindNamed(db, orgId, n, home);
    if (k) out.add(k.id);
  }
  return [...out];
}

/** Whether items of `child` may be parts of an item of `parent`: the parent's kind, or its base, lists the child's. */
export const takesPart = (parent: Pick<KindRow, 'definition'>, child: Pick<KindRow, 'id'>): boolean => (parent.definition.partIds ?? []).includes(child.id);

/**
 * SQL that holds for a kind row `alias` named by any of the names in
 * parameter `$n`: its address, one it had before, or a code that was once its prefix. Pass
 * the parameter through `kindNames`. The codes are read once, as a set of
 * (organization, kind) pairs, so a statement that tests every kind of an
 * organization never reads the codes again for each one.
 */
export const kindIsNamed = (alias: string, n: number): string => `(${alias}.address = any($${n}::text[]) or ${alias}.was && $${n}::text[] or (${alias}.org_id, ${alias}.id) in (select kc.org_id, kc.kind_id from key_codes kc where kc.code = any($${n}::text[])))`;

/** Kind names as `kindIsNamed` reads them: each as given, for an address, its list's address as the kind's (`shop/work/bugs`), and in upper case, for a code. */
export const kindNames = (names: readonly string[]): string[] => [...new Set(names.flatMap((x) => [x.trim().replace(/^([a-z0-9][a-z0-9-]*)\/work\/([a-z0-9][a-z0-9-]*)$/, '$1/$2'), x.trim().toUpperCase()]))];

/** The kind among a space's own that a name means: its slug there, its address, or a code that was once its prefix. */
export async function kindAmong<K extends Pick<KindRow, 'id' | 'address'>>(db: Db, orgId: string, kinds: readonly K[], name: string, home: string): Promise<K | undefined> {
  const direct = kinds.find((k) => k.address === name || kindSlug(k) === name);
  if (direct) return direct;
  const found = await kindNamed(db, orgId, name, home);
  return found ? kinds.find((k) => k.id === found.id) : undefined;
}
