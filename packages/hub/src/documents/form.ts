/**
 * A document's form (VAN-3041): what it holds, read from its views, so it
 * can never disagree with them. A workspace shows its documents by form.
 */
import type { Document, Model } from '@vantage/model';

export type DocumentForm = 'diagram' | 'pages' | 'deck' | 'roadmap' | 'style';

/** Every form, in the order a workspace shows them, with the heading of its section. */
export const FORMS: readonly (readonly [DocumentForm, string])[] = [
  ['diagram', 'Diagrams'],
  ['pages', 'Pages'],
  ['deck', 'Decks'],
  ['roadmap', 'Roadmaps and work'],
  ['style', 'Styles'],
];

/** A picture of the model: any view but a page of prose, a deck, or a roadmap. */
function isPicture(kind: string): boolean {
  return kind !== 'doc' && kind !== 'deck' && kind !== 'roadmap';
}

/** What a document holds: a picture makes it a diagram; else its decks, its pages, its roadmap or kind, or its style. */
export function documentForm(model: Model | undefined, document: Document | undefined): DocumentForm {
  const kinds = model?.views.map((v) => v.kind) ?? [];
  if (kinds.some(isPicture)) return 'diagram';
  if (document?.kind || kinds.includes('roadmap')) return 'roadmap';
  if (kinds.includes('deck') && !kinds.includes('doc')) return 'deck';
  if (kinds.includes('doc')) return 'pages';
  if (document?.style) return 'style';
  return 'diagram';
}
