/** A name's family, initials, and monogram: what every face and space tile on a page is drawn from. */
import { escapeHtml } from './html.ts';
import { nameOf } from './people.ts';

import { familyFor } from '@vantage/render';

export { familyFor };

/** Up to two initials: "Ada Example" is AE, "local-developer" is LD. */
export function initials(name: string): string {
  const words = name.split(/[\s._@-]+/).filter(Boolean);
  const letters = (words.length > 1 ? [words[0]!, words[1]!] : [name]).map((w) => w[0] ?? '');
  return (words.length > 1 ? letters.join('') : name.slice(0, 2)).toUpperCase();
}

/** A person's round face in a row, their name on hover. */
export function avatar(raw: string, extra = ''): string {
  const name = nameOf(raw);
  return `<span class="avatar fam-${familyFor(name)}${extra ? ` ${extra}` : ''}" title="${escapeHtml(name)}">${escapeHtml(initials(name))}</span>`;
}
