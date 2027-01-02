/**
 * The marks a written link wears (VANW-7790), the one way every page draws
 * one. A link to this hub wears the mark of the thing it opens and moves in
 * place. A link that leaves wears its site's own icon before its words and
 * a small arrow after them, and opens a new tab. React draws them with
 * `WebLink` (web-link.tsx); here they are drawn into the hub's rendered
 * Markdown, whose links carry `v-link` and are never React's own.
 */
import { siteIconPath } from '../../../hub/src/sites/paths.ts';

/** The kinds of thing a link to this hub opens. */
export type OwnMark = 'page' | 'work' | 'record';

export type LinkPlace =
  /** A page of this hub, as a path the app moves to in place. */
  | { readonly kind: 'own'; readonly href: string; readonly mark: OwnMark }
  /** Another site, by its name. */
  | { readonly kind: 'away'; readonly href: string; readonly host: string };

/** Each mark's lines, on a 16 grid. A page is a book, a work item is a ring and a record a diamond, as their marks are everywhere. */
export const OWN_MARKS: Readonly<Record<OwnMark, { readonly line: string; readonly fill?: string }>> = {
  page: { line: 'M3 3.2h7.2A1.8 1.8 0 0 1 12 5v8H4.6A1.6 1.6 0 0 1 3 11.4zM3 11.4A1.6 1.6 0 0 1 4.6 9.8H12' },
  work: { line: 'M8 3a5 5 0 1 0 0 10A5 5 0 0 0 8 3Z', fill: 'M8 3a5 5 0 0 1 0 10Z' },
  record: { line: 'M8 2.5 13.5 8 8 13.5 2.5 8Z' },
};
/** The arrow after a link that leaves, on a 10 grid. */
export const AWAY_ARROW = 'M3 2h5v5M8 2 2 8';

/** What a path of this hub opens. */
export function ownMark(path: string): OwnMark {
  if (/^\/w\/[^/]+\/work\/[^/?#]+/.test(path)) return 'work';
  if (/^\/w\/[^/]+\/decisions\/[^/?#]+/.test(path)) return 'record';
  return 'page';
}

/** Where a written address goes, seen from the hub at `origin`; none for one that is not on the web. */
export function linkPlace(href: string, origin: string): LinkPlace | undefined {
  if (!/^(?:https?:)?\/\//i.test(href) && !href.startsWith('/')) return undefined;
  if (!URL.canParse(href, origin)) return undefined;
  const url = new URL(href, origin);
  if (url.origin !== origin) return url.hostname ? { kind: 'away', href: url.href, host: url.hostname } : undefined;
  const path = `${url.pathname}${url.search}${url.hash}`;
  return { kind: 'own', href: path, mark: ownMark(path) };
}

/** A site's name as a person says it. */
export const siteName = (host: string): string => host.replace(/^www\./, '');

/** A word longer than this may break, so only its first or last letter stays with the mark beside it. */
const WORD_MAX = 24;

/** A text cut so its first word stays on the line of the icon before it, and its last on the line of the arrow after it. */
export function cutWords(text: string): readonly [first: string, middle: string, last: string] {
  const letters = Array.from(text);
  const word = (of: string | undefined, end: string | undefined): string => (of !== undefined && of.length <= WORD_MAX ? of : (end ?? ''));
  const first = word(/^\s*\S+/.exec(text)?.[0], letters[0]);
  const rest = text.slice(first.length);
  if (!rest) return [first, '', ''];
  const last = word(/\S+\s*$/.exec(rest)?.[0], Array.from(rest).at(-1));
  return [first, rest.slice(0, rest.length - last.length), last];
}

const SVG = 'http://www.w3.org/2000/svg';

function drawing(doc: Document, className: string, box: number, line: string, fill?: string): SVGSVGElement {
  const svg = doc.createElementNS(SVG, 'svg');
  for (const [k, v] of Object.entries({ class: className, viewBox: `0 0 ${box} ${box}`, 'aria-hidden': 'true' })) svg.setAttribute(k, v);
  for (const [d, filled] of [[line, false], [fill, true]] as const) {
    if (d === undefined) continue;
    const path = doc.createElementNS(SVG, 'path');
    path.setAttribute('d', d);
    if (filled) path.setAttribute('class', 'lm-fill');
    svg.append(path);
  }
  return svg;
}

function icon(doc: Document, place: LinkPlace): Element {
  if (place.kind === 'own') return drawing(doc, 'lm-i lm-own', 16, OWN_MARKS[place.mark].line, OWN_MARKS[place.mark].fill);
  const img = doc.createElement('img');
  img.className = 'lm-i';
  img.alt = '';
  img.ariaHidden = 'true';
  img.decoding = 'async';
  img.src = siteIconPath(place.host);
  return img;
}

const held = (doc: Document, ...of: readonly (Node | string)[]): HTMLSpanElement => {
  const span = doc.createElement('span');
  span.className = 'lm-n';
  span.append(...of);
  return span;
};

/** Draws one link's marks into it, once. A link that holds only a picture is left as it is. */
export function markLink(a: HTMLAnchorElement, origin: string): void {
  const place = linkPlace(a.getAttribute('href') ?? '', origin);
  a.classList.remove('v-link');
  if (!place) return;
  if (place.kind === 'own') {
    a.setAttribute('href', place.href);
    a.removeAttribute('target');
    a.removeAttribute('rel');
  }
  if (!a.textContent?.trim()) return;
  a.classList.add('lm');
  const doc = a.ownerDocument;
  const mark = icon(doc, place);
  const arrow = place.kind === 'away' ? drawing(doc, 'lm-o', 10, AWAY_ARROW) : undefined;
  if (place.kind === 'away') a.dataset['away'] = place.host;
  const [head, tail] = [a.firstChild!, a.lastChild!];
  if (head === tail && head.nodeType === Node.TEXT_NODE) {
    const [first, middle, last] = cutWords(head.nodeValue ?? '');
    if (!last) head.replaceWith(held(doc, mark, first, ...(arrow ? [arrow] : [])));
    else head.replaceWith(held(doc, mark, first), middle, ...(arrow ? [held(doc, last, arrow)] : [last]));
    return;
  }
  if (head.nodeType === Node.TEXT_NODE) {
    const [first, middle, last] = cutWords(head.nodeValue ?? '');
    head.replaceWith(held(doc, mark, first), middle + last);
  } else a.prepend(mark);
  if (!arrow) return;
  if (tail.nodeType === Node.TEXT_NODE) {
    const [first, middle, last] = cutWords(tail.nodeValue ?? '');
    tail.replaceWith(...(last ? [first + middle, held(doc, last, arrow)] : [held(doc, first, arrow)]));
  } else a.append(arrow);
}

const MARKED = 'a.v-link[href]';

/** Marks every written link the hub's Markdown brings to the page, now and as pages come and go; answers how to stop. */
export function keepLinksMarked(root: HTMLElement, origin: string): () => void {
  const mark = (of: ParentNode): void => of.querySelectorAll<HTMLAnchorElement>(MARKED).forEach((a) => markLink(a, origin));
  mark(root);
  // Run before the browser paints, so no link is ever seen without its marks.
  const seen = new MutationObserver((changes) => {
    for (const change of changes) for (const node of change.addedNodes) {
      if (!(node instanceof Element)) continue;
      if (node.matches(MARKED)) markLink(node as HTMLAnchorElement, origin);
      else mark(node);
    }
  });
  seen.observe(root, { childList: true, subtree: true });
  return () => seen.disconnect();
}

/** An address a click may follow: one of the hub's own, or one on the web. A script or any other kind gives none, so its words are no link. */
export const validHref = (href: string): string | undefined => (/^(?:https?:\/\/|[/?#])/i.test(href) ? href : undefined);
