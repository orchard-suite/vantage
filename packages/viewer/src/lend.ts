/** A page read beside a picture of another document (VAN-3110): the viewer borrows the picture with the same step a copy carries it with. */
import type { LayoutKit } from '@vantage/render/engine';
import { lend as lendViews, wanted } from '@vantage/render/lent';
import type { BundleLent, BundleView } from './bundle.ts';

export { wanted };

/** What a document lends: its pictures under the ids a page names them with. */
export function lend(document: string, views: readonly BundleView[], kit: LayoutKit | undefined): BundleLent {
  return lendViews(document, views, kit);
}
