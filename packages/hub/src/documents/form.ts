/**
 * A document's form (VAN-3041): what it holds, read from its views, so it
 * can never disagree with them. A workspace shows its documents by form.
 */
import type { Document, Model } from '@vantage/model';
import { docText, parseDeck, type AssetSource } from '@vantage/render';

export type DocumentForm = 'diagram' | 'pages' | 'deck' | 'roadmap' | 'style' | 'kind';

/** Every form a workspace lists among its documents, in order, with the heading of its section. A kind's definition is setup, listed under Settings (VAN-3068). */
export const FORMS: readonly (readonly [DocumentForm, string])[] = [
  ['diagram', 'Diagrams'],
  ['pages', 'Pages'],
  ['deck', 'Decks'],
  ['roadmap', 'Roadmaps'],
  ['style', 'Styles'],
];

/** A picture of the model: any view but a page of prose, a deck, or a roadmap. */
function isPicture(kind: string): boolean {
  return kind !== 'doc' && kind !== 'deck' && kind !== 'roadmap';
}

/**
 * What a document holds: a picture makes it a diagram; else its decks, its
 * pages, its roadmap views, or its style. A kind's definition that draws no
 * view of its own is the kind's setup, not a roadmap (VAN-3068).
 */
export function documentForm(model: Model | undefined, document: Document | undefined): DocumentForm {
  const kinds = model?.views.map((v) => v.kind) ?? [];
  if (kinds.some(isPicture)) return 'diagram';
  if (document?.kind && !document.views.length) return 'kind';
  if (document?.kind || kinds.includes('roadmap')) return 'roadmap';
  if (kinds.includes('deck') && !kinds.includes('doc')) return 'deck';
  if (kinds.includes('doc')) return 'pages';
  if (document?.style) return 'style';
  return 'diagram';
}

/** How much a document holds in its form's own word: picture views, pages, or slides; undefined for a roadmap or a style. */
export function documentParts(model: Model | undefined, form: DocumentForm, assets: AssetSource): number | undefined {
  if (!model) return undefined;
  if (form === 'diagram') return model.views.filter((v) => isPicture(v.kind) && !v.hidden).length;
  if (form === 'pages') return model.views.filter((v) => v.kind === 'doc').length;
  if (form !== 'deck') return undefined;
  let slides = 0;
  for (const v of model.views) {
    const text = v.kind === 'deck' ? docText(v, assets) : undefined;
    if (text !== undefined) slides += parseDeck(text, () => undefined).slides.length;
  }
  return slides;
}

/** What a card says a document holds: "35 slides", "1 page", "12 views". */
export function partsLabel(form: DocumentForm, parts: number | null | undefined): string {
  if (form === 'roadmap') return 'Roadmap';
  if (form === 'kind') return 'Kind of work';
  if (form === 'style') return 'Style';
  const word = form === 'deck' ? 'slide' : form === 'pages' ? 'page' : 'view';
  return parts === null || parts === undefined ? '' : `${parts} ${word}${parts === 1 ? '' : 's'}`;
}
