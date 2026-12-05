/**
 * Every page's view, by kind (VAN-5026): what a page's route answers under
 * its frame, and what the app draws it with. A new page is one more member
 * here, one route that sends it, and one view in the app.
 */
import type { SearchModel } from './search-model.ts';
import type { LibraryModel } from './library-model.ts';

export type View = ({ readonly kind: 'search' } & SearchModel) | ({ readonly kind: 'library' } & LibraryModel);

export type ViewKind = View['kind'];
export type ViewOf<K extends ViewKind> = Extract<View, { readonly kind: K }>;
