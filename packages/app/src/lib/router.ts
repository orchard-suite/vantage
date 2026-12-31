/**
 * Moving between the hub's pages without a reload (VAN-5026). The address
 * in the bar is the page shown: a click on a link inside the hub, or the
 * browser's Back, changes it, and the app asks the hub for that page's
 * model. A link the app cannot draw (a file, the API, sign-in) the browser
 * opens itself. Once the hub runs a newer release, the reader's next move
 * opens the page in full, on the newer release's code.
 */
import { useSyncExternalStore } from 'react';
import { anchored } from './anchor.ts';
import { releaseReady } from './release.ts';

const listeners = new Set<() => void>();
const tell = (): void => listeners.forEach((l) => l());

function subscribe(l: () => void): () => void {
  listeners.add(l);
  addEventListener('popstate', l);
  return () => {
    listeners.delete(l);
    removeEventListener('popstate', l);
  };
}

/** The address shown, its path and query: the page the app draws. */
export const here = (): string => `${location.pathname}${location.search}`;

/** The address shown, kept current. */
export function useHere(): string {
  return useSyncExternalStore(subscribe, here, here);
}

function hearHash(l: () => void): () => void {
  const quit = subscribe(l);
  addEventListener('hashchange', l);
  return () => {
    quit();
    removeEventListener('hashchange', l);
  };
}

/** The address's hash, kept current: a page that opens a part by its hash reads it here. */
export function useHash(): string {
  return useSyncExternalStore(hearHash, () => location.hash, () => '');
}

/** Paths the hub answers that are never a page of the app. */
const NOT_PAGES = /^\/(api|mcp|auth|signin|g|embed|assets|app|beside|oauth|\.well-known)(\/|$)|^\/(viewer|engine|editor|roadmap|telemetry)\.js$|\.(svg|png|json|yaml|pdf|pptx|zip|csv|webmanifest)$/;

/** Whether the app draws this address itself. */
export function isPage(url: URL): boolean {
  return url.origin === location.origin && !NOT_PAGES.test(url.pathname);
}

/** A question a page asks before the reader leaves it, such as unsaved words; null lets them go. */
type Guard = () => string | null;
const guards = new Set<Guard>();

/** Asks before a page with unsaved changes is left, by the app or by closing the tab. */
export function addLeaveGuard(guard: Guard): () => void {
  const unload = (e: BeforeUnloadEvent): void => {
    if (guard()) e.preventDefault();
  };
  guards.add(guard);
  addEventListener('beforeunload', unload);
  return () => {
    guards.delete(guard);
    removeEventListener('beforeunload', unload);
  };
}

/**
 * A page that asks in its own dialog before the reader moves to another
 * page: given where they go and how to go there once they answer, it
 * answers true when it holds the move.
 */
type Stop = (to: URL, go: () => void) => boolean;
const stops = new Set<Stop>();

export function addLeaveStop(stop: Stop): () => void {
  stops.add(stop);
  return () => void stops.delete(stop);
}

/** Goes to an address. `replace` takes the place of the one shown, so Back skips it. A page the app does not draw opens in full. */
export function navigate(href: string, { replace = false, asked = false }: { replace?: boolean; asked?: boolean } = {}): void {
  const url = new URL(href, location.href);
  if (!asked) for (const stop of stops) if (stop(url, () => navigate(href, { replace, asked: true }))) return;
  if (!isPage(url)) {
    location.assign(url.href);
    return;
  }
  for (const ask of guards) {
    const q = ask();
    if (q && !confirm(q)) return;
  }
  const to = `${url.pathname}${url.search}${url.hash}`;
  if (to === `${location.pathname}${location.search}${location.hash}`) return tell();
  if (releaseReady()) {
    location.assign(url.href);
    return;
  }
  if (replace) history.replaceState(null, '', to);
  else history.pushState(null, '', to);
  tell();
}

/** Puts the address a page settled on (after the hub sent it on) in the bar, in place of the one asked for. */
export function settle(href: string): void {
  if (href === here()) return;
  history.replaceState(null, '', `${href}${location.hash}`);
  tell();
}

/** Whether the address asks, after its #, for this to be done on the page it opens. It is asked for once: the address no longer says so. */
export function takeAsk(what: string): boolean {
  if (location.hash !== `#${what}`) return false;
  history.replaceState(null, '', `${location.pathname}${location.search}`);
  return true;
}

/** The part of a click a link is read from: the browser's own event, or React's. */
type LinkClick = Pick<MouseEvent, 'defaultPrevented' | 'button' | 'metaKey' | 'ctrlKey' | 'shiftKey' | 'altKey' | 'target'>;

const linkAt = (e: LinkClick): HTMLAnchorElement | undefined => {
  const a = (e.target as Element | null)?.closest?.('a[href]');
  return a instanceof HTMLAnchorElement ? a : undefined;
};

/**
 * The app's page a plain left click on a link goes to; none for a modifier,
 * a new tab, a download, or a link marked `data-full`, which are the browser's.
 */
export function pageClicked(e: LinkClick): URL | undefined {
  if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return undefined;
  const a = linkAt(e);
  if (!a || (a.target && a.target !== '_self') || a.hasAttribute('download') || a.hasAttribute('data-full')) return undefined;
  const url = new URL(a.href, location.href);
  return isPage(url) ? url : undefined;
}

const newTab = (href: string): void => void window.open(href, '_blank', 'noopener');
let outside = newTab;

/** Opens an address away from this page, which stays as it is: a new tab, or the person's browser from a pane inside another app. */
export const openOutside = (href: string): void => outside(href);

/**
 * For a page that is no page of the app, such as a pane inside another app:
 * nothing may take its place, since it has no way back. Every web link
 * clicked, a new tab's and a download's too, and every move the code makes,
 * goes to `open`. A link to a part of this same page stays the browser's.
 */
export function leadLinks(open: (to: URL) => void, root: Document = document): () => void {
  const click = (e: MouseEvent): void => {
    const a = linkAt(e);
    if (e.defaultPrevented || !a || a.getAttribute('href')!.startsWith('#')) return;
    const url = new URL(a.href, location.href);
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return;
    e.preventDefault();
    open(url);
  };
  const unstop = addLeaveStop((to) => {
    open(to);
    return true;
  });
  outside = (href) => open(new URL(href, location.href));
  root.addEventListener('click', click);
  return () => {
    unstop();
    outside = newTab;
    root.removeEventListener('click', click);
  };
}

/** Takes over every click on a link to one of the app's pages, so it moves in place. */
export function takeLinks(root: Document = document): () => void {
  const click = (e: MouseEvent): void => {
    const url = pageClicked(e);
    if (!url) return;
    // A link to a part of this same page moves the hash only.
    if (url.pathname === location.pathname && url.search === location.search && url.hash) {
      // The hash is there already, so nothing changes to follow: the reader asks for that part again.
      if (url.hash === location.hash) anchored(url.hash)?.scrollIntoView();
      return;
    }
    e.preventDefault();
    navigate(url.href);
  };
  // Back and Forward are moves too: once a newer release is ready, the page they land on opens in full.
  const back = (): void => {
    if (releaseReady()) location.reload();
  };
  root.addEventListener('click', click);
  addEventListener('popstate', back);
  return () => {
    root.removeEventListener('click', click);
    removeEventListener('popstate', back);
  };
}
