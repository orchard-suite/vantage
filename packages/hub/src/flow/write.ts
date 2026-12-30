/**
 * A flow written into a kind's own document (VAN-3062): its steps and its
 * gates' roles, laid into the head's YAML so every other part of the
 * document stays as its author wrote it. A kind with a base keeps only what
 * its steps change from it (VAN-3179 point 3). A new
 * kind is a document of its own that builds on a template's shipped base
 * or on another kind, and draws no lifecycle until someone changes its
 * path: it is never a copy. The save path checks and registers both.
 */
import { isMap, isSeq, parseDocument, stringify, type Document as YamlDocument } from 'yaml';
import { lifecycleOf, TEMPLATE_BASE, type FlowSpec, type Template } from './shape.ts';
import type { LifecycleMove, LifecycleState, ProofAct } from '@vantage/model';
import { lifecycleFrom, type LifecycleEdit } from './lifecycle-edit.ts';
import type { KindDef } from '../tracking/kinds.ts';
import { layActors, type Lifecycle } from '../tracking/kind-changes.ts';
import { stepsOf, writeSteps } from '../tracking/kind-whole.ts';

/** The YAML of a new kind that follows its base, a template's shipped path or another kind, until someone gives it its own. */
export function newKindYaml(o: { readonly name: string; readonly template: Template; readonly approvers: readonly string[] } | { readonly name: string; readonly base: string }): string {
  if ('base' in o) return stringify({ vantage: 1, title: o.name, description: `${o.name}: work built on ${o.base} (VAN-3025).`, kind: { name: o.name, base: o.base } });
  const kind: Record<string, unknown> = { name: o.name, base: TEMPLATE_BASE[o.template] };
  if (o.template === 'gated') kind['roles'] = { approver: [...o.approvers] };
  return stringify({ vantage: 1, title: o.name, description: `${o.name}: work that ships along the ${o.template} path (VAN-3059).`, kind });
}

/** A lifecycle laid into a kind's document: what it changes from its base, or, for a kind with none, the view the kind follows, each other part of that view kept. */
function laySteps(doc: YamlDocument, base: KindDef | undefined, want: Lifecycle, fresh: { readonly direction?: string; readonly question?: (name: string) => string }): void {
  if (base) return writeSteps(doc, base, want);
  const name = String(doc.getIn(['kind', 'name']) ?? 'this kind');
  const named = doc.getIn(['kind', 'lifecycle']);
  const viewId = typeof named === 'string' && named ? named : 'lifecycle';
  doc.setIn(['kind', 'lifecycle'], viewId);
  const views = doc.get('views');
  const at = isSeq(views) ? views.items.findIndex((v) => isMap(v) && v.get('id') === viewId) : -1;
  if (at >= 0) {
    doc.setIn(['views', at, 'states'], doc.createNode(want.states));
    doc.setIn(['views', at, 'moves'], doc.createNode(want.moves));
    return;
  }
  const view = { id: viewId, kind: 'lifecycle', title: `How ${name} moves`, ...(fresh.question ? { question: fresh.question(name) } : {}), ...(fresh.direction ? { direction: fresh.direction } : {}), states: want.states, moves: want.moves };
  if (isSeq(views)) doc.addIn(['views'], doc.createNode(view));
  else doc.set('views', doc.createNode([view]));
}

/** The document and the steps its kind has now, over its base. */
function read(yaml: string, base: KindDef | undefined): { readonly doc: YamlDocument; readonly before: Lifecycle } {
  const doc = parseDocument(yaml);
  const before = isMap(doc.get('kind')) ? stepsOf(yaml, base) : undefined;
  if (!before) throw new Error('this document holds no kind');
  return { doc, before };
}

/** What the one move between two states asks for and sets, which a stage editor never shows and so keeps. */
const asksOf = (was: readonly LifecycleMove[]): Pick<LifecycleMove, 'form' | 'set' | 'owner'> => (was.length === 1 ? { ...(was[0]!.form ? { form: was[0]!.form } : {}), ...(was[0]!.set ? { set: was[0]!.set } : {}), ...(was[0]!.owner ? { owner: was[0]!.owner } : {}) } : {});

/** A path's steps with what the stage editor does not show kept as the kind had it: a state's page or limit, the shelf, and the moves among the states before delivery. */
function keepUnseen(spec: FlowSpec, before: Lifecycle): Lifecycle {
  const written = lifecycleOf(spec, before.states);
  const had = new Map(before.states.map((s) => [s.id, s]));
  const states = written.states.map((s): LifecycleState => {
    const { description: _d, evidence: _e, ...was } = had.get(s.id) ?? s;
    return { ...was, ...s };
  });
  states.push(...before.states.filter((s) => s.aside && !states.some((x) => x.id === s.id)));
  const drawn = before.moves.filter((m) => !m.free);
  const says = (m: LifecycleMove): string => JSON.stringify([[...(m.who ?? ['author'])].sort(), !!m.approval, m.self_approve !== false, [...(m.needs ?? [])].sort()]);
  const texts = (m: LifecycleMove, of: readonly LifecycleState[]): string => of.filter((s) => s.id === m.to).map((s) => s.text).join();
  const moves = written.moves.map((m) => drawn.find((x) => x.from === m.from && x.to === m.to && says(x) === says(layActors(m)) && texts(m, states) === texts(m, before.states)) ?? { ...asksOf(drawn.filter((x) => x.from === m.from && x.to === m.to)), ...m });
  const stage = new Set(spec.stages.map((s) => s.id));
  const open = (id: string): boolean => !stage.has(id) && states.some((s) => s.id === id);
  moves.push(...drawn.filter((m) => open(m.from) && open(m.to) && !moves.some((x) => x.from === m.from && x.to === m.to)));
  return { states, moves, free: false, binding: before.binding };
}

/**
 * The document's YAML with its kind following this path: its steps, as
 * what they change from its base or as its own lifecycle view, and each
 * gate's role set to the approvers named. Roles no gate names stay.
 */
export function withFlow(yaml: string, spec: FlowSpec, base: KindDef | undefined): string {
  const { doc, before } = read(yaml, base);
  laySteps(doc, base, keepUnseen(spec, before), { direction: 'right', question: (name) => `What carries ${name} from its commits to the people who use it?` });
  const named = doc.getIn(['kind', 'roles']);
  const roles = { ...(isMap(named) ? (named.toJSON() as Record<string, string[]>) : {}), ...lifecycleOf(spec).roles };
  if (Object.keys(roles).length) doc.setIn(['kind', 'roles'], doc.createNode(roles));
  return doc.toString({ lineWidth: 0 });
}

/**
 * The document's YAML with its kind drawing these states and moves
 * (lifecycle-edit.ts): what they change from its base, or set on its own
 * lifecycle view when it builds on none, every other part of the view kept
 * (its title, a free or binding mark).
 */
export function withLifecycle(yaml: string, edit: LifecycleEdit, base: KindDef | undefined): string {
  const { doc, before } = read(yaml, base);
  laySteps(doc, base, { ...lifecycleFrom(edit, before), free: before.free, binding: before.binding }, {});
  return doc.toString({ lineWidth: 0 });
}

/** The document's YAML with what proof does to the kind's items set (VAN-3170): `kind.proof` moves them or shows beside them. */
export function withProofAct(yaml: string, act: ProofAct): string {
  const doc = parseDocument(yaml);
  if (!doc.has('kind')) throw new Error('this document holds no kind');
  doc.setIn(['kind', 'proof'], act);
  return doc.toString({ lineWidth: 0 });
}

/**
 * The document's YAML with Sprout's work at one step set (VAN-5043 point 7):
 * `kind.sprout.<state>` holds the button and the program's instructions,
 * and a step with neither drops out, as does the map once it is empty.
 * Every other part of the document stays as its author wrote it.
 */
export function withStepSprout(yaml: string, state: string, work: { readonly button?: string | undefined; readonly instructions?: string | undefined }): string {
  const doc = parseDocument(yaml);
  if (!doc.has('kind')) throw new Error('this document holds no kind');
  const set = Object.fromEntries(Object.entries({ button: work.button?.trim(), instructions: work.instructions?.trim() }).filter(([, v]) => v));
  if (Object.keys(set).length) doc.setIn(['kind', 'sprout', state], doc.createNode(set));
  else if (doc.hasIn(['kind', 'sprout', state])) doc.deleteIn(['kind', 'sprout', state]);
  const left = doc.getIn(['kind', 'sprout']) as { items?: unknown[] } | undefined;
  if (left && !left.items?.length) doc.deleteIn(['kind', 'sprout']);
  return doc.toString({ lineWidth: 0 });
}
