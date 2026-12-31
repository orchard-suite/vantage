/**
 * The words a reader finds in a document's views, for the comments that sit
 * on parts of them (VAN-3048): a page's text, a deck's slides, and a
 * picture's boxes and lines. Read on a render thread, with the save's check
 * or by itself when a comment is written.
 */
import { markName, type Model, type ResolvedDeckView, type ResolvedView } from '@vantage/model';
import { docFileRef, docPage, docText, isHtmlSlide, MapAssetSource, parseDeck, plainText, type AssetSource } from '@vantage/render';
import type { SlideContent } from '@vantage/layout';
import { loadStored, type ImportMap } from '../documents/model.ts';
import type { PartWords, SlideWords } from '../page-comments/locate.ts';

/** Each view's words, by its id; a view that is gone, or whose text is, has none. */
export type ViewWords = Readonly<Record<string, PartWords>>;

function slideText(s: SlideContent, v: ResolvedDeckView, assets: AssetSource): string {
  const bullets = (list: SlideContent['bullets']): string[] => list.map((b) => `${b.number ?? ''} ${b.text}`);
  const drawn = s.figure && isHtmlSlide(s.figure.ref) ? assets.read(docFileRef(v, s.figure.ref)) : undefined;
  return [
    ...s.paragraphs,
    ...bullets(s.bullets),
    ...s.columns.flatMap((c) => [c.heading, ...c.paragraphs, ...bullets(c.bullets)]),
    ...s.stats.flatMap((x) => [x.value, x.label]),
    ...(s.table ? [...s.table.header, ...s.table.rows.flat()] : []),
    ...(s.chart ? [s.chart.title ?? '', ...s.chart.labels, ...s.chart.series.map((x) => x.name)] : []),
    s.quote ?? '',
    s.callout ?? '',
    s.figure?.alt ?? '',
    drawn ? plainText(new TextDecoder().decode(drawn)) : '',
  ].join(' ');
}

function wordsOfView(model: Model, v: ResolvedView, assets: AssetSource): PartWords | undefined {
  if (v.kind === 'doc') {
    const page = docPage(v, assets);
    return page && { kind: 'text', text: plainText(page.html) };
  }
  if (v.kind === 'deck') {
    const text = docText(v, assets);
    if (text === undefined) return undefined;
    const deck = parseDeck(text, (id) => model.nodes.get(id)?.name);
    return { kind: 'slides', slides: deck.slides.map((s): SlideWords => ({ id: s.id, title: s.title, text: slideText(s, v, assets) })) };
  }
  if (v.kind === 'board') {
    const names = new Map(v.marks.map((m) => [m.id, markName(m)]));
    return { kind: 'boxes', boxes: [...names].map(([id, name]) => ({ id, name })), lines: v.arrows.flatMap((a) => (typeof a.from === 'string' && typeof a.to === 'string' ? [[names.get(a.from) ?? a.from, names.get(a.to) ?? a.to] as const] : [])) };
  }
  // A line drawn between two containers stands for the relations between what they hold.
  const names = (id: string): string[] => {
    const out: string[] = [];
    for (let n = model.nodes.get(id); n; n = n.parentId ? model.nodes.get(n.parentId) : undefined) out.push(n.name);
    return out;
  };
  const relations = v.kind === 'relation' ? v.relations : model.relations;
  return { kind: 'boxes', boxes: [...model.nodes.values()].map((n) => ({ id: n.id, name: n.name })), lines: relations.flatMap((r) => names(r.from).flatMap((from) => names(r.to).map((to) => [from, to] as const))) };
}

export function wordsInViews(model: Model, assets: AssetSource, views: readonly string[]): ViewWords {
  const out: Record<string, PartWords> = {};
  for (const v of model.views) {
    if (!views.includes(v.id)) continue;
    const words = wordsOfView(model, v, assets);
    if (words) out[v.id] = words;
  }
  return out;
}

export interface ViewWordsInput {
  readonly yaml: string;
  readonly imports: ImportMap;
  /** The version's pages and slides, by path. */
  readonly files: Readonly<Record<string, Uint8Array>>;
  readonly views: readonly string[];
}

/** The words of some of a saved version's views. */
export function viewWords(input: ViewWordsInput): ViewWords {
  const model = loadStored(input.yaml, input.imports).model;
  return model ? wordsInViews(model, new MapAssetSource({ ...input.files }), input.views) : {};
}
