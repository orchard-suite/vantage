// upstream: t3code markdown.links@67bcb9f534a8b47e70216b15a085c615296f94b3
/**
 * Where a link in an answer goes. A web link opens outside the hub, a link
 * to one of the hub's own pages moves in place, a link to a Sprout
 * conversation draws as that conversation, a link to a part of the answer
 * scrolls to it, and anything else is words with no link.
 */
import { SPROUT_PAGE } from '../../../../hub/src/sprout/contract.ts';

function resolveExternalWebLink(href: string | null | undefined): URL | null {
  if (!href) return null;
  try {
    const url = new URL(href.startsWith('//') ? `https:${href}` : href);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
    return url;
  } catch {
    return null;
  }
}

/** The address of a web link, or null for a link that is not one. */
export function resolveExternalWebLinkHref(href: string | null | undefined): string | null {
  return resolveExternalWebLink(href)?.href ?? null;
}

/** The host a web link goes to, or null for a link that is not one. */
export function resolveExternalWebLinkHost(href: string | undefined): string | null {
  return resolveExternalWebLink(href)?.hostname || null;
}

export type MarkdownLinkTarget =
  /** A part of this answer, by its heading's id. */
  | { readonly kind: 'fragment'; readonly href: string }
  /** A Sprout conversation in this hub. */
  | { readonly kind: 'conversation'; readonly id: string; readonly href: string }
  /** A page of this hub, as a path the app moves to in place. */
  | { readonly kind: 'page'; readonly href: string }
  /** A page on the web, or mail: it opens outside the hub. */
  | { readonly kind: 'outside'; readonly href: string; readonly host: string | null }
  /** Nothing a click can open. */
  | { readonly kind: 'none' };

/** The conversation a hub path names, or null when it names another page. */
function conversationIdAt(path: string): string | null {
  if (!path.startsWith(`${SPROUT_PAGE}/`)) return null;
  const id = path.slice(SPROUT_PAGE.length + 1);
  if (id === '' || id.includes('/')) return null;
  try {
    return decodeURIComponent(id);
  } catch {
    return id;
  }
}

/** Reads where a link goes. `origin` is the hub's own address, such as `https://hub.example.com`. */
export function markdownLinkTarget(href: string | undefined, origin: string): MarkdownLinkTarget {
  if (!href) return { kind: 'none' };
  if (href.startsWith('#')) return href.length > 1 ? { kind: 'fragment', href } : { kind: 'none' };
  const web = resolveExternalWebLink(href);
  // A path from the hub's root is the hub's; a path beside the page shown names nothing here.
  const own = web ? (web.origin === origin ? web : null) : href.startsWith('/') && !href.startsWith('//') ? new URL(href, origin) : null;
  if (own) {
    const path = `${own.pathname}${own.search}${own.hash}`;
    const id = conversationIdAt(own.pathname);
    return id === null ? { kind: 'page', href: path } : { kind: 'conversation', id, href: path };
  }
  if (web) return { kind: 'outside', href: web.href, host: web.hostname || null };
  // Mail and chat addresses open in their own program.
  if (/^(?:mailto|ircs?|xmpp):/i.test(href)) return { kind: 'outside', href, host: null };
  return { kind: 'none' };
}
