/** How a document's claims stand (VAN-3221), on one line under its title: how many moved, or how many say what they rest on, and the page with why. */
import type { DocClaims } from '../../../hub/src/web/rests.ts';

export const ClaimsLine = ({ c }: { readonly c: DocClaims }) => (
  <p className="fc-line">
    <span>{c.stale ? `${c.stale} ${c.stale === 1 ? 'part of this rests' : 'parts of this rest'} on something that changed since` : `${c.held} ${c.held === 1 ? 'claim, with what it rests' : 'claims, each with what it rests'} on`}</span>
    <a href={c.href}>{c.stale ? 'See what changed' : 'See why'}</a>
  </p>
);
