/**
 * What a document's pictures and decks say, as data (VAN-3089 point 2): a
 * public site ships it as the text an agent reads, beside the page that
 * shows it. A picture answers its view in the document's own language,
 * with the boxes and relations it names written out, so it is read whole
 * with no other call. A deck answers its slides as its Markdown holds
 * them. A page of words is not here: its text is written from the page
 * the site shows.
 *
 * It says only what the picture's reader can open: a box's evidence, its
 * binding, and a comment in the file stay behind.
 */
import { computeVisible, type SlideContent } from '@vantage/layout';
import { ancestorsOf, descendantsOf, type Model, type ModelNode, type ModelRelation, type ResolvedRelationView, type ResolvedView } from '@vantage/model';
import type { DeckResources } from './hrefs.ts';
import { deckSlides } from './deck/deck.ts';

export type ViewWords = { readonly picture: Readonly<Record<string, unknown>> } | { readonly slides: readonly SlideContent[] };

/** Each picture's and each deck's words, by view id. */
export type SiteWords = Readonly<Record<string, ViewWords>>;

/** What a view says of how it is drawn or listed, never of what it shows. */
const LOOK = new Set(['tags', 'group', 'hidden', 'pins', 'direction', 'layers', 'columns']);

/** What holds a view's own words, ids, and views, never a box: a step labeled `cache` names no box. */
const SAYS = new Set(['id', 'title', 'question', 'notes', 'view', 'heading', 'text', 'label', 'description', 'reply', 'note', 'alt', 'kind', 'shape']);

export function siteWords(model: Model, res: DeckResources): SiteWords {
  const out: Record<string, ViewWords> = {};
  for (const v of model.views) {
    if (v.kind === 'doc') continue;
    out[v.id] = v.kind === 'deck' ? { slides: deckSlides(model, v, res) ?? [] } : { picture: v.kind === 'relation' ? relationWords(model, v) : otherWords(model, v) };
  }
  return out;
}

/** A map with nothing said twice as nothing: no undefined, no false, no empty text, list, or map. */
function said(m: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(m).filter(([, v]) => v !== undefined && v !== false && v !== '' && !(typeof v === 'object' && v !== null && !Object.keys(v).length)));
}

/** The boxes named, each inside the containers it sits in, in the document's order. */
function boxes(model: Model, named: ReadonlySet<string>): Record<string, unknown>[] {
  const shown = new Set([...named].flatMap((id) => [id, ...ancestorsOf(model, id)]));
  const write = (id: string): Record<string, unknown>[] => {
    const n = model.nodes.get(id);
    return n && shown.has(id) ? [box(n, n.childIds.flatMap(write))] : [];
  };
  return model.roots.flatMap(write);
}

const box = (n: ModelNode, children: readonly unknown[]): Record<string, unknown> =>
  said({ id: n.id, name: n.name, type: n.typeName, subtitle: n.subtitle, description: n.description, url: n.url, tags: n.tags, facts: n.facts, bullets: n.bullets, value: n.value, note: n.note, children });

const relation = (r: ModelRelation): Record<string, unknown> => said({ from: r.from, to: r.to, via: r.via, both: r.both, kind: r.kind === 'sync' ? undefined : r.kind, label: r.label, description: r.description });

function relationWords(model: Model, v: ResolvedRelationView): Record<string, unknown> {
  const hidden = new Set(v.hide.flatMap((id) => [id, ...descendantsOf(model, id)]));
  const relations = v.relations.filter((r) => !hidden.has(r.from) && !hidden.has(r.to));
  // A group drawn shut opens on the site, so what it holds is said too.
  const drawn = [...computeVisible(model, v).nodes.keys(), ...v.collapse.flatMap((id) => descendantsOf(model, id)), ...relations.flatMap((r) => [r.from, r.to, ...r.via])];
  return said({
    id: v.id,
    title: v.title,
    question: v.question,
    notes: v.notes,
    nodes: boxes(model, new Set(drawn.filter((id) => !hidden.has(id)))),
    relations: relations.map(relation),
    paths: v.paths.map((p) => said({ title: p.title, steps: p.steps.map((s) => said({ from: s.from, to: s.to, label: s.label, text: s.text })) })),
    annotations: v.annotations,
    highlights: v.highlights,
  });
}

/** Any other picture is its own words: its steps, its items, its panels. The boxes it names are written out under it. */
function otherWords(model: Model, v: Exclude<ResolvedView, { kind: 'relation' | 'doc' | 'deck' }>): Record<string, unknown> {
  const named = new Set<string>();
  const look = (x: unknown): void => {
    if (typeof x === 'string') {
      if (model.nodes.has(x)) named.add(x);
    } else if (Array.isArray(x)) x.forEach(look);
    else if (x && typeof x === 'object') for (const [k, y] of Object.entries(x)) if (!SAYS.has(k)) look(y);
  };
  const own = said(Object.fromEntries(Object.entries(v).filter(([k]) => !LOOK.has(k))));
  look(own);
  return said({ ...own, nodes: boxes(model, named) });
}
