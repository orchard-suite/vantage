/**
 * A flow written into a kind's own document (VAN-3062): the kind block's
 * lifecycle and roles, and the lifecycle view, laid into the head's YAML so
 * every other part of the document stays as its author wrote it. A new
 * kind is a document of its own that builds on a template's shipped base
 * or on another kind, and draws no lifecycle until someone changes its
 * path: it is never a copy. The save path checks and registers both.
 */
import { parseDocument, stringify } from 'yaml';
import { lifecycleOf, TEMPLATE_BASE, type FlowSpec, type Template } from './shape.ts';
import type { LifecycleMove, LifecycleState, ProofAct } from '@vantage/model';
import { lifecycleFrom, type LifecycleEdit } from './lifecycle-edit.ts';

/** The YAML of a new kind that follows its base, a template's shipped path or another kind, until someone gives it its own. */
export function newKindYaml(o: { readonly name: string; readonly template: Template; readonly approvers: readonly string[] } | { readonly name: string; readonly base: string }): string {
  if ('base' in o) return stringify({ vantage: 1, title: o.name, description: `${o.name}: work built on ${o.base} (VAN-3025).`, kind: { name: o.name, base: o.base } });
  const kind: Record<string, unknown> = { name: o.name, base: TEMPLATE_BASE[o.template] };
  if (o.template === 'gated') kind['roles'] = { approver: [...o.approvers] };
  return stringify({ vantage: 1, title: o.name, description: `${o.name}: work that ships along the ${o.template} path (VAN-3059).`, kind });
}

/**
 * The document's YAML with its kind following this path: its own lifecycle
 * view (the one `kind.lifecycle` names, else a new `lifecycle` view), and
 * each gate's role set to the approvers named. Roles no gate names stay.
 */
export function withFlow(yaml: string, spec: FlowSpec, opening: readonly LifecycleState[]): string {
  const doc = parseDocument(yaml);
  const kind = doc.get('kind') as { get(k: string): unknown; set(k: string, v: unknown): void } | undefined;
  if (!kind || typeof kind.get !== 'function') throw new Error('this document holds no kind');
  const written = lifecycleOf(spec, opening);
  const named = kind.get('lifecycle');
  const viewId = typeof named === 'string' && named ? named : 'lifecycle';
  kind.set('lifecycle', viewId);
  const roles = (kind.get('roles') as { toJSON?: () => unknown } | undefined)?.toJSON?.() as Record<string, string[]> | undefined;
  kind.set('roles', doc.createNode({ ...(roles ?? {}), ...written.roles }));
  const name = String(kind.get('name') ?? 'this kind');
  const views = (doc.get('views') as { items?: unknown[] } | undefined)?.items;
  const view = { id: viewId, kind: 'lifecycle', title: `How ${name} moves`, question: `What carries ${name} from its commits to the people who use it?`, direction: 'right', states: written.states, moves: written.moves };
  const at = views?.findIndex((v) => (v as { get?: (k: string) => unknown }).get?.('id') === viewId) ?? -1;
  if (views && at >= 0) {
    const old = views[at] as { get(k: string): unknown };
    doc.setIn(['views', at], doc.createNode({ ...view, title: String(old.get('title') ?? view.title), question: String(old.get('question') ?? view.question) }));
  } else if (views) doc.addIn(['views'], doc.createNode(view));
  else doc.set('views', doc.createNode([view]));
  return doc.toString({ lineWidth: 0 });
}

/**
 * The document's YAML with its kind drawing these states and moves
 * (lifecycle-edit.ts): set on its own lifecycle view, every other part of
 * the view kept (its title, a free or binding mark), or laid into a new
 * view when the kind followed its base until now.
 */
export function withLifecycle(yaml: string, edit: LifecycleEdit, before: { readonly states: readonly LifecycleState[]; readonly moves: readonly LifecycleMove[] }): string {
  const doc = parseDocument(yaml);
  const kind = doc.get('kind') as { get(k: string): unknown; set(k: string, v: unknown): void } | undefined;
  if (!kind || typeof kind.get !== 'function') throw new Error('this document holds no kind');
  const { states, moves } = lifecycleFrom(edit, before);
  const named = kind.get('lifecycle');
  const viewId = typeof named === 'string' && named ? named : 'lifecycle';
  kind.set('lifecycle', viewId);
  const views = (doc.get('views') as { items?: unknown[] } | undefined)?.items;
  const at = views?.findIndex((v) => (v as { get?: (k: string) => unknown }).get?.('id') === viewId) ?? -1;
  if (views && at >= 0) {
    doc.setIn(['views', at, 'states'], doc.createNode(states));
    doc.setIn(['views', at, 'moves'], doc.createNode(moves));
  } else {
    const name = String(kind.get('name') ?? 'this kind');
    const view = { id: viewId, kind: 'lifecycle', title: `How ${name} moves`, states, moves };
    if (views) doc.addIn(['views'], doc.createNode(view));
    else doc.set('views', doc.createNode([view]));
  }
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
