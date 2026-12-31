/**
 * What a document says of the estate (VAN-0004): the repository it is
 * about, whether it holds a page, and each box of a system's diagram, with
 * whether a page here names it, whether it is bound to a real thing, and
 * the files its evidence names. A person, a third party's system, a
 * grouping, and a box that only holds others are none of them things the
 * estate must explain. Read on a render thread, in the pass a save makes.
 */
import { codeTies, evidenceLines, type Document, type Model, type ModelNode } from '@vantage/model';
import { docPages, type AssetSource } from '@vantage/render';
import type { DocumentForm } from '../documents/form.ts';

export interface BoxFacts {
  readonly id: string;
  readonly name: string;
  /** A page of its own document names it. */
  readonly paged: boolean;
  /** It stands for a thing a connector reads, or a line says what it rests on. */
  readonly bound: boolean;
  /** The files its evidence names, its own or the nearest box around it. */
  readonly files: readonly string[];
}

export interface EstateFacts {
  readonly repository?: string;
  readonly paged: boolean;
  readonly boxes: readonly BoxFacts[];
}

const OUTSIDE: ReadonlySet<ModelNode['role']> = new Set<ModelNode['role']>(['actor', 'external', 'boundary']);

const ours = (n: ModelNode): boolean => !OUTSIDE.has(n.role) && !n.childIds.length && n.namespace === undefined;

/** What a document says of the estate; undefined for one that says nothing of it, such as a template or a plan. */
export function estateFactsOf(model: Model, document: Document | undefined, assets: AssetSource, form: DocumentForm): EstateFacts | undefined {
  if (model.template) return undefined;
  const pages = [...docPages(model, assets).values()];
  const repository = document?.docs?.repository;
  const evidence = codeTies(document?.evidence);
  const rests = new Set(evidenceLines(document?.evidence).map((e) => e.to));
  const kind = document?.docs?.kind;
  // A drawing of an idea or a standard owes no code its evidence; one that names nothing real is an idea too.
  const system = form === 'diagram' && (kind === 'system' || (kind === undefined && (repository !== undefined || evidence.length > 0 || [...model.nodes.values()].some((n) => n.bind !== undefined))));
  if (!system) return repository === undefined ? undefined : { repository, paged: pages.length > 0, boxes: [] };
  const named = new Set(pages.flatMap((p) => p.nodes));
  const files = (n: ModelNode): string[] => {
    for (let at: ModelNode | undefined = n; at; at = at.parentId === undefined ? undefined : model.nodes.get(at.parentId)) {
      const own = evidence.filter((e) => e.to === at!.id).flatMap((e) => e.files);
      if (own.length) return [...new Set(own)];
    }
    return [];
  };
  const boxes = [...model.nodes.values()].filter(ours).map((n): BoxFacts => ({ id: n.id, name: n.name, paged: named.has(n.id), bound: n.bind !== undefined || rests.has(n.id), files: files(n) }));
  return { ...(repository !== undefined ? { repository } : {}), paged: pages.length > 0, boxes };
}
