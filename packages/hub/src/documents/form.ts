/**
 * A document's form (VAN-3041): what it holds, read from its views, so it
 * can never disagree with them. A workspace shows its documents by form.
 */
import { isLiveView, type Document, type Model } from '@vantage/model';
import { docText, parseDeck, type AssetSource } from '@vantage/render';
import type { DocumentForm } from './form-words.ts';

export { FORMS, partsLabel, type DocumentForm } from './form-words.ts';

/** A picture of the model: any view but a page of prose, a deck, or one the hub draws from its items (a roadmap, a goal tree). */
function isPicture(kind: string): boolean {
  return kind !== 'doc' && kind !== 'deck' && !isLiveView(kind);
}

/**
 * What a document holds: a picture makes it a diagram, and a whiteboard alone a whiteboard (VAN-3056); else its decks, its
 * pages, its roadmap views, or its style. A kind's definition that draws no
 * view of its own is the kind's setup, not a roadmap (VAN-3068).
 */
export function documentForm(model: Model | undefined, document: Document | undefined): DocumentForm {
  // A guide is a book of pages (guide.ts), whatever pictures and decks its pages show.
  if (document?.guide) return 'guide';
  const kinds = model?.views.map((v) => v.kind) ?? [];
  const pictures = kinds.filter(isPicture);
  if (pictures.length) return pictures.every((k) => k === 'board') ? 'board' : 'diagram';
  if (document?.kind && !document.views.length) return 'kind';
  if (document?.kind || kinds.some(isLiveView)) return 'roadmap';
  if (kinds.includes('deck') && !kinds.includes('doc')) return 'deck';
  if (kinds.includes('doc')) return 'pages';
  if (document?.style) return 'style';
  return 'diagram';
}

/** How much a document holds in its form's own word: picture views, pages, or slides; undefined for a roadmap or a style. */
export function documentParts(model: Model | undefined, form: DocumentForm, assets: AssetSource): number | undefined {
  if (!model) return undefined;
  if (form === 'diagram') return model.views.filter((v) => isPicture(v.kind) && !v.hidden).length;
  if (form === 'pages' || form === 'guide') return model.views.filter((v) => v.kind === 'doc').length;
  if (form !== 'deck') return undefined;
  let slides = 0;
  for (const v of model.views) {
    const text = v.kind === 'deck' ? docText(v, assets) : undefined;
    if (text !== undefined) slides += parseDeck(text, () => undefined).slides.length;
  }
  return slides;
}
