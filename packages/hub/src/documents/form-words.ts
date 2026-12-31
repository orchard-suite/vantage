/**
 * A document's form in words (VAN-3041): every form, the heading of its
 * section, and what a card says it holds. Pure, so a page in the browser
 * reads the same words.
 */
export type DocumentForm = 'diagram' | 'pages' | 'guide' | 'deck' | 'roadmap' | 'style' | 'kind' | 'board';

/** Every form a workspace lists among its documents, in order, with the heading of its section. A kind's definition is setup, listed under Settings (VAN-3068). */
export const FORMS: readonly (readonly [DocumentForm, string])[] = [
  ['diagram', 'Diagrams'],
  ['board', 'Whiteboards'],
  ['pages', 'Pages'],
  ['guide', 'Guides'],
  ['deck', 'Decks'],
  ['roadmap', 'Roadmaps'],
  ['style', 'Styles'],
];

/** What a card says a document holds: "35 slides", "1 page", "12 views". */
export function partsLabel(form: DocumentForm, parts: number | null | undefined): string {
  if (form === 'roadmap') return 'Roadmap';
  if (form === 'board') return 'Whiteboard';
  if (form === 'kind') return 'Kind of work';
  if (form === 'style') return 'Style';
  const word = form === 'deck' ? 'slide' : form === 'pages' || form === 'guide' ? 'page' : 'view';
  return parts === null || parts === undefined ? '' : `${parts} ${word}${parts === 1 ? '' : 's'}`;
}
