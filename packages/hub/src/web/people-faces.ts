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

/** Each space's two letters, none alike: its words' initials, else its first and last word's, else its first letter and a later one. */
export function monograms(spaces: readonly { readonly slug: string; readonly name: string }[]): ReadonlyMap<string, string> {
  const taken = new Set<string>();
  const out = new Map<string, string>();
  for (const s of spaces) {
    const words = s.name.split(/[\s._@-]+/).filter(Boolean);
    const letters = s.name.replace(/[^\p{L}\p{N}]/gu, '');
    const tries = [initials(s.name), words.length > 2 ? `${words[0]![0]}${words[words.length - 1]![0]}` : '', ...[...letters.slice(1)].map((c) => `${letters[0]}${c}`)].map((t) => t.toUpperCase()).filter((t) => t.length === 2);
    const pick = tries.find((t) => !taken.has(t)) ?? initials(s.name);
    taken.add(pick);
    out.set(s.slug, pick);
  }
  return out;
}

/** A person's round face in a row, their name on hover. */
export function avatar(raw: string, extra = ''): string {
  const name = nameOf(raw);
  return `<span class="avatar fam-${familyFor(name)}${extra ? ` ${extra}` : ''}" title="${escapeHtml(name)}">${escapeHtml(initials(name))}</span>`;
}
