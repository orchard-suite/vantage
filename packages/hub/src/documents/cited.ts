/**
 * What names a box or a link, told to a person before they take it out of
 * the picture: the documents, records, and items elsewhere that link to it,
 * the pages and views of its own document, and what goes with it. A source
 * the reader may not open is counted, never named.
 */
import type { Model, ResolvedRelationView, ResolvedView } from '@vantage/model';
import { parseDocument } from 'yaml';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { readerNarrowing } from '../access/narrowing.ts';
import { listComments, onDocument } from '../comments.ts';
import { documentUrl } from '../decisions/backlinks.ts';
import { badRequest } from '../http.ts';
import { linkedToPart } from '../identity/linked.ts';
import { namedNodes, nodesDrawn } from '../render/view-digest.ts';
import { linksFor } from '../text/links.ts';
import { readAttachments } from './assets.ts';
import { boxAndInside, countMentions, linkKey, linksBehind, linkWords, removeLinks, type LinkName } from './graph-edits.ts';
import { loadStored } from './model.ts';
import type { DocumentRow, VersionRow } from './repo.ts';
import { finder, refsOf, type RefRole } from './yaml-refs.ts';

export interface CitedRow {
  readonly text: string;
  readonly sub?: string;
  readonly href?: string;
}

export interface CitedGroup {
  readonly title: string;
  readonly rows: readonly CitedRow[];
}

export interface Cited {
  /** What would go, in the words the picture shows. */
  readonly name: string;
  /** The version this answer is true of. */
  readonly version: string;
  /** The links a drawn arrow stands for, each one a person may take out alone. */
  readonly links: readonly (LinkName & { readonly words: string })[];
  readonly groups: readonly CitedGroup[];
  /** Sources in places the reader cannot open. */
  readonly hidden: number;
}

interface Place {
  readonly p: Principal;
  readonly workspace: string;
  readonly document: DocumentRow;
  readonly head: VersionRow;
}

const plural = (n: number, one: string): string => `${n} ${one}${n === 1 ? '' : 's'}`;
const group = (title: string, rows: readonly CitedRow[]): CitedGroup[] => (rows.length ? [{ title, rows }] : []);

/** What a view loses beside the box itself, by how it names it. */
const LOSES: Partial<Record<RefRole, string>> = { step: 'story steps', note: 'notes', highlight: 'highlights', message: 'messages' };

function modelOf(head: VersionRow): Model {
  const model = loadStored(head.yaml, head.imports).model;
  if (!model) throw badRequest('the document does not read as a diagram; fix its YAML first');
  return model;
}

export async function boxCited(ctx: AppContext, at: Place, id: string): Promise<Cited> {
  const model = modelOf(at.head);
  const node = model.nodes.get(id);
  if (!node) throw badRequest(`node ${id} not found in this document`);
  const gone = boxAndInside(model, id);
  const [elsewhere, pages, comments] = await Promise.all([
    linkedToPart(ctx, at.p, at.document.org_id, { doc: at.document.id, refs: [...gone.keys()] }),
    pagesNaming(ctx, at, model, gone),
    listComments(ctx.db, onDocument(at.document.id), { open: true }),
  ]);
  const links = await linksFor(ctx, at.p, elsewhere.sources.filter((s) => s.kind === 'record' || s.kind === 'item').map((s) => s.address));
  let unseen = 0;
  const rows = elsewhere.sources.flatMap((s): CitedRow[] => {
    if (s.document) return [{ text: s.document.name, sub: 'a document', href: documentUrl(s.document.workspace, s.document.slug, s.document.view) }];
    const l = links.get(s.address);
    if (!l) return (unseen++, []);
    return [{ text: `${s.address} (${l.title})`, sub: s.kind === 'record' ? 'a decision record' : 'a work item', href: l.url }];
  });

  const doc = parseDocument(at.head.yaml);
  const find = finder(doc, new Set([...model.nodes.values()].filter((n) => n.namespace !== undefined).map((n) => n.id)));
  const lost = refsOf(doc).filter((r) => gone.has(find(r.text) ?? ''));
  const views = model.views.flatMap((v): CitedRow[] => {
    const drawn = v.kind === 'relation' ? nodesDrawn(model, v) : namedNodes(model, v);
    const mine = lost.filter((r) => r.view === v.id);
    if (!mine.length && ![...gone.keys()].some((g) => drawn.has(g))) return [];
    const also = [...new Set(mine.flatMap((r) => LOSES[r.role] ?? []))];
    return [{ text: v.title, href: documentUrl(at.workspace, at.document.slug, v.id), ...(also.length ? { sub: `loses ${also.join(' and ')} too` } : {}) }];
  });
  const touching = new Map<string, LinkName>();
  for (const r of [...model.relations, ...model.views.flatMap((v) => (v.kind === 'relation' ? v.relations : []))]) if ([r.from, r.to, ...r.via].some((x) => gone.has(x))) touching.set(linkKey(r), r);
  // A story step with no words draws an arrow of its own in a view that has none; beside the same link with its words it is not a second link.
  const worded = new Set([...touching.values()].filter((l) => l.label).map((l) => `${l.from}>${l.to}`));
  const going = [...touching.values()].filter((l) => l.label || !worded.has(`${l.from}>${l.to}`));
  const open = comments.filter((c) => c.targets.some((t) => gone.has(t))).length;
  const evidence = lost.filter((r) => r.role === 'evidence').length;
  const rest: CitedRow[] = [...(open ? [{ text: `${plural(open, 'open comment')} on it`, sub: 'kept, with no box to point at' }] : []), ...(evidence ? [{ text: `${plural(evidence, 'line')} of evidence` }] : [])];
  return {
    name: node.name,
    version: at.head.id,
    links: [],
    groups: [
      ...group('Linked from elsewhere', rows),
      ...group('Pages that name it, which keep the words', pages.rows),
      ...group('Views that show it', views),
      ...group('Boxes inside it, which go too', [...gone].filter(([g]) => g !== id).map(([, name]) => ({ text: name }))),
      ...group('Links that go with it', going.map((l) => ({ text: linkWords(model, l) }))),
      ...group('On the box', rest),
    ],
    hidden: elsewhere.hidden + unseen + pages.hidden,
  };
}

/** The document's own pages that name the boxes: each file, and each page written in the YAML. */
async function pagesNaming(ctx: AppContext, at: Place, model: Model, gone: ReadonlyMap<string, string>): Promise<{ rows: CitedRow[]; hidden: number }> {
  const files = at.head.attachments.filter((a) => /\.md$/i.test(a.path));
  const [bytes, narrowed] = await Promise.all([readAttachments(ctx, at.document.org_id, files), readerNarrowing(ctx.db, at.p, at.document)]);
  const rows: CitedRow[] = [];
  let hidden = 0;
  const add = (text: string, view: ResolvedView | undefined, name: string): void => {
    const n = countMentions(text, gone);
    if (n) rows.push({ text: view?.title ?? name, sub: plural(n, 'time'), href: documentUrl(at.workspace, at.document.slug, view?.id) });
  };
  for (const [path, data] of Object.entries(bytes)) {
    const text = new TextDecoder().decode(data);
    if (!narrowed?.pages.has(path)) add(text, model.views.find((v) => 'file' in v && v.file === path), path);
    else if (countMentions(text, gone)) hidden++;
  }
  for (const v of model.views) if ('text' in v && typeof v.text === 'string') add(v.text, v, v.id);
  return { rows, hidden };
}

const stepsOf = (v: ResolvedRelationView): number => v.paths.reduce((n, p) => n + p.steps.length, 0);

/** The links behind the arrows a person picked, and what else of the document changes when they all go. */
export function linksCited(at: Pick<Place, 'workspace' | 'document' | 'head'>, view: string, arrows: readonly string[], folded: ReadonlySet<string>): Cited {
  const model = modelOf(at.head);
  const links = linksBehind(model, view, arrows, folded);
  if (!links.length) throw badRequest('no link of this view is drawn there');
  const gone = new Set(links.map(linkKey));
  const after = loadStored(removeLinks(at.head.yaml, at.head.imports, view, links).yaml, at.head.imports).model;
  const rows = model.views.flatMap((v): CitedRow[] => {
    const now = after?.views.find((x) => x.id === v.id);
    if (v.kind !== 'relation' || now?.kind !== 'relation') return [];
    const steps = stepsOf(v) - stepsOf(now);
    const lost = v.relations.some((r) => gone.has(linkKey(r))) && !now.relations.some((r) => gone.has(linkKey(r)));
    if (!steps && (v.id === view || !lost)) return [];
    return [{ text: v.title, href: documentUrl(at.workspace, at.document.slug, v.id), ...(steps ? { sub: `loses ${plural(steps, 'story step')} too` } : {}) }];
  });
  return {
    name: links.length === 1 ? linkWords(model, links[0]!) : plural(links.length, 'link'),
    version: at.head.id,
    links: links.map((l) => ({ ...l, words: linkWords(model, l) })),
    groups: group('Views that change with it', rows),
    hidden: 0,
  };
}
