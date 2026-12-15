/**
 * An item's place among the others in the text space (VAN-5011): the
 * lines its card carries for its parent chain, its parts, and its links,
 * and the `#parts` and `#links` reads. The page draws the same read.
 */
import type { LinkTarget, PartRow, Related } from '../tracking/related.ts';

/** One part in a line: what it is, where it stands, who answers for it, when it should be done, and its page. */
export function partLine(x: PartRow, home: string): string {
  const when = x.forecast ? `85% by ${x.forecast.p85}${x.setsDate ? ', sets the date' : ''}` : x.class === 'done' ? 'done' : 'no forecast';
  return `${x.key} ${x.title}; ${x.stateText}; owner ${x.owner ?? 'none'}; ${when}${x.workspace !== home ? `; in ${x.workspace}` : ''}; ${x.url}`;
}

/** A part in an area the reader is not cleared for: its state, and nothing that names it. */
const sealedLine = (x: Related['partsSealed'][number]): string => `a part in an area you are not cleared for; ${x.stateText}`;

export const linkLine = (t: LinkTarget): string => `${t.text}${t.title ? ` ${t.title}` : ''}${t.url ? ` ${t.url}` : ''}`;

/** What the card says of the parts: a line each up to the page, then the read for the rest and the count hidden. */
function partLines(key: string, r: Related): string[] {
  return [
    ...r.parts.map((x) => partLine(x, r.workspace)),
    ...(r.partsTotal > r.parts.length ? [`${r.partsTotal - r.parts.length} more: vantage_read ${key}#parts`] : []),
    ...r.partsSealed.map(sealedLine),
    ...(r.partsHidden ? [`${r.partsHidden} you may not see`] : []),
  ];
}

/** The card's fields for an item's place: its parents from the top, its parts, and its links by relation. Empty ones are left out. */
export function relatedFields(key: string, r: Related): Record<string, unknown> {
  const parts = partLines(key, r);
  const links = Object.fromEntries(r.links.map((g) => [g.label.toLowerCase(), g.targets.map(linkLine)]));
  return {
    ...(r.chain.length ? { parents: r.chain.map((c) => `${c.key} ${c.title} ${c.url}`) } : {}),
    ...(parts.length ? { parts } : {}),
    ...(r.links.length || r.linksHidden ? { links: { ...links, ...(r.linksHidden ? { hidden: `${r.linksHidden} you may not see` } : {}) } } : {}),
  };
}

/** The `#parts` read: every part the reader may see, with done of total. */
export function partsText(key: string, r: Related): string {
  const head = `${key} parts: ${r.partsTotal}, ${r.partsDone} done${r.partsHidden ? `; ${r.partsHidden} you may not see` : ''}`;
  return [head, ...r.parts.map((x) => partLine(x, r.workspace)), ...r.partsSealed.map(sealedLine)].join('\n');
}

/** The `#links` read: each relation both ways, a line per link. */
export function linksText(key: string, r: Related): string {
  const n = r.links.reduce((s, g) => s + g.targets.length, 0);
  return [`${key} links: ${n}${r.linksHidden ? `; ${r.linksHidden} you may not see` : ''}`, ...r.links.flatMap((g) => [`${g.label}:`, ...g.targets.map((t) => `  ${linkLine(t)}`)])].join('\n');
}
