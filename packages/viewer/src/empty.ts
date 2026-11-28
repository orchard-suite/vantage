/**
 * What an empty stage says. A version still drawing says so. A document
 * that defines a kind draws its items as a roadmap (VAN-3036), so only a
 * document with no views at all is empty.
 */
import type { Bundle } from './bundle.ts';
import { h } from './dom.ts';
import { icon } from './icons.ts';

/** Fills the empty stage for this bundle and answers the header's title. */
export function fillEmpty(empty: HTMLElement, bundle: Bundle): string {
  empty.classList.add('show');
  if (bundle.pending) {
    empty.append(icon('info', 28), h('p', undefined, 'Rendering this version. The picture appears here when it is ready.'));
    return 'Rendering';
  }
  empty.append(icon('page', 28), h('p', undefined, 'This document has no views yet.'));
  return 'No views';
}
