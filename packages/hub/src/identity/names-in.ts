/**
 * What a text names, read with nothing else of the hub loaded, so a render
 * thread can: the keys, terms, and addresses it writes as links, and its
 * prose, which the link index reads for names written with no markup.
 */
import { acronymsIn } from '@vantage/model';
import { renderDoc, type DocPage, type DocSection } from '@vantage/render';

/** One place of a source (a page of a document, a record's field, an item's body, a passage of a day) and what it names. */
export interface PlaceNames {
  readonly kind: 'page' | 'body' | 'passage';
  readonly id: string;
  /** `item:SHOP-12`, `decision:SHOP-2001`, `term:cost plus`, or a web or mail address. */
  readonly names: readonly string[];
  /** The views of its own document it links to, as `view`, `view/box`, or `view#heading`. */
  readonly views: readonly string[];
  /** Its prose, with no code, headings, or link targets. */
  readonly text: string;
  readonly acronyms: readonly string[];
}

const place = (kind: PlaceNames['kind'], id: string, sections: readonly DocSection[], views: readonly string[] = []): PlaceNames => {
  const text = sections.map((s) => s.text).filter(Boolean).join('\n');
  return { kind, id, names: [...new Set(sections.flatMap((s) => s.names))], views, text, acronyms: acronymsIn(text) };
};

/** What a page of a document names. */
export function pageNames(view: string, page: DocPage): PlaceNames {
  const views = page.links.filter((l) => l.view !== view).map((l) => (l.target === undefined ? l.view : `${l.view}${l.kind === 'anchor' ? '#' : '/'}${l.target}`));
  return place('page', view, page.sections, [...new Set(views)]);
}

/** What each field of a record, or an item's body, names. */
export const bodyNames = (fields: readonly (readonly [string, string])[]): PlaceNames[] => fields.filter(([, text]) => text.trim()).map(([id, text]) => place('body', id, renderDoc('', text).sections));

/** What each passage of a journal day names, by its heading; the words before the first heading are the passage with no name. */
export const passageNames = (text: string): PlaceNames[] => renderDoc('', text).sections.map((s) => place('passage', s.heading, [s]));
