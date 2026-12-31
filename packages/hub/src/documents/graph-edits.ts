/**
 * The edits a person makes on the drawn picture: rename a box, link two
 * boxes, take a link out, take a box out. Each is an edit to the YAML and
 * says nothing of where a thing is drawn: the engine lays the view out
 * again (VAN-3056). A box keeps its id when its name changes, so every
 * page that names it by id still finds it.
 */
import { isMap, isSeq, parseDocument, type Document, type YAMLMap } from 'yaml';
import { slug, type Model, type ModelRelation, type ResolvedRelationView } from '@vantage/model';
import type { AppContext } from '../context.ts';
import { badRequest } from '../http.ts';
import { readAttachments } from './assets.ts';
import { likeSiblings, writeBack } from './edit.ts';
import { loadStored, type ImportMap } from './model.ts';
import type { VersionRow } from './repo.ts';
import { finder, findNode, findView, nodesOf, refsOf, scalar, sequence, type NodeRef } from './yaml-refs.ts';

/** A link as the model holds it: its ends, its words, and what it passes through. */
export interface LinkName {
  readonly from: string;
  readonly to: string;
  readonly label?: string | undefined;
  readonly via?: readonly string[] | undefined;
}

export interface GraphEdit {
  readonly yaml: string;
  readonly message: string;
  /** Boxes the edit took out, id to name: pages of the document that name them keep the words and lose the pointer. */
  readonly gone?: ReadonlyMap<string, string>;
}

export const linkKey = (l: LinkName): string => JSON.stringify([l.from, l.to, l.label ?? '', l.via ?? []]);

const nameOf = (model: Model, id: string): string => model.nodes.get(id)?.name ?? id;

export const linkWords = (model: Model, l: LinkName): string => `${nameOf(model, l.from)} → ${nameOf(model, l.to)}${l.label ? `, ${l.label}` : ''}`;

/** The text parsed to edit, and the model it stands for before the edit. */
function open(yaml: string, imports: ImportMap): { doc: Document; model: Model; foreign: ReadonlySet<string> } {
  const doc = parseDocument(yaml);
  if (doc.errors.length) throw badRequest('document does not parse', { errors: doc.errors.map((e) => e.message) });
  const model = loadStored(yaml, imports).model;
  if (!model) throw badRequest('the document does not read as a diagram; fix its YAML first');
  return { doc, model, foreign: new Set([...model.nodes.values()].filter((n) => n.namespace !== undefined).map((n) => n.id)) };
}

/** A box this document declares; one an import brings is changed where it is written. */
function ownNode(doc: Document, model: Model, id: string): ReturnType<typeof findNode> {
  const n = model.nodes.get(id);
  if (n?.namespace !== undefined) throw badRequest(`${n.name} comes from another document this one imports. Change it there`);
  return findNode(doc, id);
}

export function relationView(model: Model, id: string): ResolvedRelationView {
  const v = model.views.find((x) => x.id === id);
  if (!v) throw badRequest(`view ${id} not found`);
  if (v.kind !== 'relation') throw badRequest(`${v.title} is a ${v.kind} view; links are drawn in a relation view`);
  return v;
}

/**
 * Runs a change to the boxes and leaves every other reference pointing where
 * it did: one written by a name that now finds another box, or none, is
 * written as the id it meant.
 */
function keepingRefs(doc: Document, foreign: ReadonlySet<string>, refs: readonly NodeRef[], change: () => void): void {
  const before = finder(doc, foreign);
  const meant = refs.map((r) => before(r.text));
  change();
  const after = finder(doc, foreign);
  refs.forEach((r, i) => {
    const id = meant[i];
    if (id !== undefined && after(r.text) !== id) r.set(id);
  });
}

export function renameBox(yaml: string, imports: ImportMap, id: string, to: string): GraphEdit {
  const { doc, model, foreign } = open(yaml, imports);
  const { map } = ownNode(doc, model, id);
  const name = to.trim().replace(/\s+/g, ' ');
  if (!name) throw badRequest('a box needs a name');
  keepingRefs(doc, foreign, refsOf(doc), () => {
    // A box with no id takes its id from its name, so the id it had is written down before the name moves.
    if (map.get('id', true) === undefined && slug(name) !== id) map.items.unshift(doc.createPair('id', id));
    const was = map.get('name', true);
    if (was && typeof was === 'object' && 'value' in was) (was as { value: unknown }).value = name;
    else map.set('name', name);
  });
  return { yaml: writeBack(yaml, doc), message: `rename ${id} to ${name}` };
}

export function addLink(yaml: string, imports: ImportMap, view: string, link: LinkName): GraphEdit {
  const { doc, model } = open(yaml, imports);
  const drawn = relationView(model, view);
  for (const end of [link.from, link.to]) if (!model.nodes.has(end)) throw badRequest(`node ${end} not found in this document`);
  const holds = (a: string, b: string): boolean => {
    for (let c = model.nodes.get(b)?.parentId; c !== undefined; c = model.nodes.get(c)?.parentId) if (c === a) return true;
    return false;
  };
  const [from, to] = [nameOf(model, link.from), nameOf(model, link.to)];
  if (link.from === link.to) throw badRequest('a link joins two boxes');
  if (holds(link.from, link.to) || holds(link.to, link.from)) throw badRequest(`${from} and ${to} sit one inside the other, which the picture already shows`);
  const label = link.label?.trim();
  if (drawn.relations.some((r) => linkKey(r) === linkKey({ from: link.from, to: link.to, label }))) throw badRequest(`${from} already links to ${to} with those words`);
  const list = sequence(doc, findView(doc, view), 'relations');
  const made = doc.createNode({ from: link.from, to: link.to, ...(label ? { label } : {}) }) as YAMLMap;
  // One line, as a link is written, unless the view's own are written long.
  if (!list.items.length) made.flow = true;
  list.add(likeSiblings(list.items, made));
  return { yaml: writeBack(yaml, doc), message: `link ${link.from} to ${link.to}` };
}

/** The links a drawn arrow stands for. A box the reader sees folded also ends the links of what is inside it. */
export function linksBehind(model: Model, view: string, arrows: readonly string[], folded: ReadonlySet<string>): LinkName[] {
  const within = (id: string, box: string): boolean => {
    for (let c: string | undefined = id; c !== undefined; c = model.nodes.get(c)?.parentId) if (c === box) return true;
    return false;
  };
  const ends = arrows.map((a) => a.split('>')).filter((a): a is [string, string] => a.length === 2);
  const at = (id: string, box: string): boolean => id === box || (folded.has(box) && within(id, box));
  const out = new Map<string, LinkName>();
  for (const r of relationView(model, view).relations) {
    const chain = [r.from, ...r.via, r.to];
    const drawn = chain.some((id, i) => i > 0 && ends.some(([a, b]) => at(chain[i - 1]!, a) && at(id, b) && !(folded.has(a) && a === b)));
    if (drawn) out.set(linkKey(r), { from: r.from, to: r.to, label: r.label, via: r.via });
  }
  return [...out.values()];
}

/** The view and every view it builds on: the ones whose own links it draws. */
function chainOf(doc: Document, view: string): Set<string> {
  const seen = new Set<string>();
  const walk = (id: string): void => {
    if (seen.has(id)) return;
    seen.add(id);
    const parents = findView(doc, id).get('extends');
    for (const p of isSeq(parents) ? parents.items : [parents]) {
      const name = scalar(p);
      if (name !== undefined) walk(name);
    }
  };
  walk(view);
  return seen;
}

/** Takes links out of a map's `relations`. A relation that lists several ends keeps the others, split where one line can no longer say them. */
function dropRelations(doc: Document, host: YAMLMap, find: (t: string) => string | undefined, gone: ReadonlySet<string>): void {
  const list = host.get('relations');
  if (!isSeq(list)) return;
  list.items = list.items.flatMap((r) => {
    if (!isMap(r)) return [r];
    const texts = (key: string): string[] => {
      const v = r.get(key);
      return (isSeq(v) ? v.items : [r.get(key, true)]).map(scalar).filter((t): t is string => t !== undefined);
    };
    const id = (t: string): string => find(t) ?? t;
    const label = scalar(r.get('label', true));
    const via = texts('via').map(id);
    const [froms, tos] = [texts('from'), texts('to')];
    const left = froms.map((from) => ({ from, to: tos.filter((to) => !gone.has(linkKey({ from: id(from), to: id(to), label, via }))) })).filter((x) => x.to.length);
    if (left.reduce((n, x) => n + x.to.length, 0) === froms.length * tos.length) return [r];
    const ends = (m: YAMLMap, key: string, list: readonly string[]): void => m.set(key, list.length === 1 ? list[0] : doc.createNode(list, { flow: true }));
    // Each group of sources that keeps the same targets stays one relation.
    const groups = new Map<string, { from: string[]; to: string[] }>();
    for (const x of left) (groups.get(x.to.join('\0')) ?? groups.set(x.to.join('\0'), { from: [], to: x.to }).get(x.to.join('\0'))!).from.push(x.from);
    return [...groups.values()].map((g, i) => {
      const m = i === 0 ? r : (r.clone() as YAMLMap);
      ends(m, 'from', g.from);
      ends(m, 'to', g.to);
      const own = scalar(r.get('id', true));
      // A view that includes a relation by its id takes every one whose id starts with it.
      if (i > 0 && own !== undefined) m.set('id', `${own}-part${i + 1}`);
      return m;
    });
  });
  if (!list.items.length) host.delete('relations');
}

const relationIds = (doc: Document): Set<string> => {
  const list = doc.get('relations');
  return new Set((isSeq(list) ? list.items : []).map((r) => (isMap(r) ? scalar(r.get('id', true)) : undefined)).filter((x): x is string => x !== undefined));
};

/** Takes out what still names a relation that is gone by its id: a view's include, a walkthrough's highlight. */
function forgetRelations(doc: Document, had: ReadonlySet<string>): void {
  const has = relationIds(doc);
  const lost = new Set([...had].filter((id) => !has.has(id)));
  const views = doc.get('views');
  if (!lost.size || !isSeq(views)) return;
  const prune = (map: YAMLMap, key: string): void => {
    const list = map.get(key);
    if (!isSeq(list)) return;
    list.items = list.items.filter((i) => !lost.has(scalar(i) ?? ''));
    if (!list.items.length) map.delete(key);
  };
  for (const v of views.items) {
    if (!isMap(v)) continue;
    const inc = v.get('include');
    if (isMap(inc)) {
      prune(inc, 'relations');
      if (!inc.items.length) v.delete('include');
    }
    const steps = v.get('steps');
    if (isSeq(steps)) for (const s of steps.items) if (isMap(s)) prune(s, 'highlight');
  }
}

/**
 * Takes out the story steps that walk a link that is gone, in every view
 * that drew it: a step whose arrow is not there would draw it again. A view
 * that still draws the link by its own words keeps its steps.
 */
function dropSteps(doc: Document, was: Model, imports: ImportMap, find: (t: string) => string | undefined, gone: ReadonlySet<string>): void {
  const bare = doc.clone();
  const views = bare.get('views');
  if (isSeq(views)) for (const v of views.items) if (isMap(v)) v.delete('paths');
  const unwalked = loadStored(bare.toString(), imports).model;
  for (const v of was.views) {
    if (v.kind !== 'relation' || !v.relations.some((r) => gone.has(linkKey(r)))) continue;
    const now = unwalked?.views.find((x) => x.id === v.id);
    if (now?.kind === 'relation' && now.relations.some((r) => gone.has(linkKey(r)))) continue;
    const map = findView(doc, v.id);
    const paths = map.get('paths');
    if (!isSeq(paths)) continue;
    for (const p of [...paths.items]) {
      const steps = isMap(p) ? p.get('steps') : undefined;
      if (!isSeq(steps)) continue;
      steps.items = steps.items.filter((s) => {
        if (!isMap(s)) return true;
        const [from, to] = ['from', 'to'].map((k) => find(scalar(s.get(k, true)) ?? ''));
        const label = scalar(s.get('label', true));
        const walked = v.relations.filter((r) => r.from === from && r.to === to && (label === undefined || r.label === label));
        return !walked.length || walked.some((r) => !gone.has(linkKey(r)));
      });
      if (!steps.items.length) paths.items.splice(paths.items.indexOf(p), 1);
    }
    if (!paths.items.length) map.delete('paths');
  }
}

export function removeLinks(yaml: string, imports: ImportMap, view: string, links: readonly LinkName[]): GraphEdit {
  const { doc, model, foreign } = open(yaml, imports);
  const drawn = relationView(model, view);
  const gone = new Set(links.map(linkKey));
  const have = new Map<string, ModelRelation>(drawn.relations.map((r) => [linkKey(r), r]));
  for (const l of links) if (!have.has(linkKey(l))) throw badRequest(`${linkWords(model, l)} is not a link of ${drawn.title}`);
  const find = finder(doc, foreign);
  const had = relationIds(doc);
  const chain = chainOf(doc, view);
  if (isMap(doc.contents)) dropRelations(doc, doc.contents, find, gone);
  for (const id of chain) dropRelations(doc, findView(doc, id), find, gone);
  forgetRelations(doc, had);
  dropSteps(doc, model, imports, find, gone);
  const next = writeBack(yaml, doc);
  const after = loadStored(next, imports).model;
  const still = after ? relationView(after, view).relations.find((r) => gone.has(linkKey(r))) : undefined;
  if (still) throw badRequest(`${linkWords(model, still)} comes from another document this one imports. Take it out there`);
  const [first] = links;
  return { yaml: next, message: links.length === 1 && first ? `remove link ${first.from} to ${first.to}` : `remove ${links.length} links from ${view}` };
}

/** A box and every box inside it, id to name. */
export function boxAndInside(model: Model, id: string): Map<string, string> {
  const out = new Map<string, string>();
  const walk = (x: string): void => {
    const n = model.nodes.get(x);
    if (!n) return;
    out.set(x, n.name);
    n.childIds.forEach(walk);
  };
  walk(id);
  return out;
}

export function removeBox(yaml: string, imports: ImportMap, id: string): GraphEdit {
  const { doc, model, foreign } = open(yaml, imports);
  ownNode(doc, model, id);
  const gone = boxAndInside(model, id);
  const had = relationIds(doc);
  const find = finder(doc, foreign);
  const refs = refsOf(doc);
  const isGone = (r: NodeRef): boolean => gone.has(find(r.text) ?? '');
  const kept = refs.filter((r) => !isGone(r));
  const lost = refs.filter(isGone);
  keepingRefs(doc, foreign, kept, () => {
    // The last first: a message goes before the one that holds it, which hands what is left under it to its own list.
    for (const r of lost.reverse()) r.drop();
    const at = nodesOf(doc).find((n) => n.id === id)!;
    at.list.items.splice(at.list.items.indexOf(at.map), 1);
    if (!at.list.items.length) at.parent?.delete('children');
  });
  forgetRelations(doc, had);
  const views = doc.get('views');
  // A short page or deck written in the YAML names boxes as a page file does.
  if (isSeq(views)) {
    for (const v of views.items) {
      const text = isMap(v) ? (v.get('text', true) as { value?: unknown } | undefined) : undefined;
      if (typeof text?.value === 'string') text.value = forgetBoxes(text.value, gone);
    }
  }
  return { yaml: writeBack(yaml, doc), message: `remove ${id}`, gone };
}

/** Code in a page, which names nothing: a fenced block, or a span between backticks. */
const CODE = /(^ {0,3}(`{3,}|~{3,})[^\n]*\n[\s\S]*?(?:^ {0,3}\2[`~]*[ \t]*$|(?![\s\S])))|(`+)(?!`)[\s\S]*?[^`]\3(?!`)/gm;

/** How a page names a box of its own document: `[[id]]`, `[[id|words]]`, `[words](node:id)`, `[words](view:v/id)`. */
const MENTION = /\[\[([^\]|\n]+)(?:\|([^\]\n]+))?\]\]|(?<!!)\[((?:[^[\]\n]|\[[^\]\n]*\])*)\]\((?:node:([^)\s]+)|(view:[^)\s/]+)\/([^)\s]+))\)/g;

/** Each mention of the boxes in a page's text, outside its code, given to `each`, whose answer takes its place. */
function mentions(text: string, each: (id: string, whole: string, m: { words: string | undefined; view: string | undefined }) => string): string {
  const prose = (t: string): string =>
    t.replace(MENTION, (whole, bare?: string, words?: string, linked?: string, node?: string, view?: string, inView?: string) => {
      const written = bare?.trim() ?? node ?? inView ?? '';
      const id = bare === undefined && /%[0-9a-f]{2}/i.test(written) ? decodeURIComponent(written) : written;
      return each(id, whole, { words: bare === undefined ? linked : words?.trim(), view });
    });
  let out = '';
  let at = 0;
  for (const m of text.matchAll(CODE)) {
    out += prose(text.slice(at, m.index)) + m[0];
    at = m.index + m[0].length;
  }
  return out + prose(text.slice(at));
}

/** How many times a page names one of the boxes. */
export function countMentions(text: string, boxes: { has(id: string): boolean }): number {
  let n = 0;
  mentions(text, (id, whole) => (boxes.has(id) && n++, whole));
  return n;
}

/** The page with each box that is gone named in plain words, so it reads the same and points at nothing. */
export function forgetBoxes(text: string, gone: ReadonlyMap<string, string>): string {
  return mentions(text, (id, whole, m) => {
    const name = gone.get(id);
    if (name === undefined) return whole;
    return m.view !== undefined ? `[${m.words ?? name}](${m.view})` : (m.words ?? name);
  });
}

/** The version's page files that name a box that is gone, each as it reads without it. */
export async function pagesWithout(ctx: Pick<AppContext, 'blob' | 'log'>, orgId: string, head: Pick<VersionRow, 'attachments'>, gone: ReadonlyMap<string, string>): Promise<Record<string, Uint8Array> | undefined> {
  const out: Record<string, Uint8Array> = {};
  for (const [path, bytes] of Object.entries(await readAttachments(ctx, orgId, head.attachments.filter((a) => /\.md$/i.test(a.path))))) {
    const was = new TextDecoder().decode(bytes);
    const now = forgetBoxes(was, gone);
    if (now !== was) out[path] = new TextEncoder().encode(now);
  }
  return Object.keys(out).length ? out : undefined;
}
