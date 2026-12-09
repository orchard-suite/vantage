/**
 * Sprout's acts on the page beside the dock (VAN-5042 point 10): the page's
 * declaration and what it draws make the page Sprout reads with a message,
 * and an act Sprout calls runs here. Go scrolls to a heading, mark lights a
 * passage, panel opens one the page marks with `data-sprout-panel`, and
 * filter opens the address the declaration gives it. Each moves only what
 * the person sees; an act the page does not offer does nothing.
 */
import { PAGE_ACTS, PAGE_LIMITS, type PageAct, type PageActKind, type PageRef } from '../../../hub/src/sprout/contract.ts';
import type { PageDecl } from './page-sprout.ts';

/** The highlight a marked passage is drawn with; its color is the page's look. */
export const MARK_HIGHLIGHT = 'sprout-mark';
const PANEL = 'data-sprout-panel';

const words = (s: string | null | undefined): string => (s ?? '').replace(/\s+/g, ' ').trim();
const unique = (list: readonly string[]): string[] => [...new Set(list.filter(Boolean))].slice(0, PAGE_LIMITS.targets).map((s) => s.slice(0, PAGE_LIMITS.words));

/** The page's own body, apart from the frame and the dock. */
export const pageRoot = (): HTMLElement | null => document.querySelector<HTMLElement>('main#main');

const headings = (root: ParentNode): HTMLElement[] => [...root.querySelectorAll<HTMLElement>('h1,h2,h3')];
const panels = (root: ParentNode): HTMLElement[] => [...root.querySelectorAll<HTMLElement>(`[${PANEL}]`)];

const SAYS: Record<PageActKind, string> = {
  go: 'scroll to a heading',
  mark: "light a passage, by its exact words",
  panel: 'open a panel',
  filter: 'narrow the list',
};

/** The acts the page offers, each with where it can go as drawn now. */
function actsOf(decl: PageDecl, root: ParentNode | null): PageAct[] {
  const targets: Record<PageActKind, string[] | undefined> = {
    go: root ? unique(headings(root).map((h) => words(h.textContent))) : [],
    mark: undefined,
    panel: root ? unique(panels(root).map((p) => p.getAttribute(PANEL) ?? '')) : [],
    filter: unique(Object.keys(decl.filters ?? {})),
  };
  return decl.acts.filter((a) => targets[a] === undefined || targets[a].length > 0).map((act) => ({ act, says: SAYS[act], ...(targets[act] ? { targets: targets[act] } : {}) }));
}

/** The page a message carries: where it is, its things, the words selected, and the acts open on it. */
export function pageRefOf(href: string, title: string, decl: PageDecl, selected: string, root: ParentNode | null = pageRoot()): PageRef {
  const acts = actsOf(decl, root);
  const said = words(selected).slice(0, PAGE_LIMITS.selected);
  return { href, title, things: decl.things.slice(0, PAGE_LIMITS.things), ...(said ? { selected: said } : {}), ...(acts.length ? { acts: acts.slice(0, PAGE_LIMITS.acts) } : {}) };
}

/** The range of the first place the words stand in the page's text, across the elements they span. */
export function findPassage(root: Node, passage: string): Range | null {
  const want = words(passage).toLowerCase();
  if (!want) return null;
  const nodes: Text[] = [];
  const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let n = walk.nextNode(); n; n = walk.nextNode()) nodes.push(n as Text);
  // The page's text with runs of space as one, and where each of its letters came from.
  let flat = '';
  const from: { node: Text; at: number }[] = [];
  for (const node of nodes) {
    const t = node.data;
    for (let i = 0; i < t.length; i++) {
      const space = /\s/.test(t[i]!);
      if (space && (flat.endsWith(' ') || flat === '')) continue;
      flat += space ? ' ' : t[i]!.toLowerCase();
      from.push({ node, at: i });
    }
  }
  const start = flat.indexOf(want);
  if (start < 0) return null;
  const a = from[start]!;
  const b = from[start + want.length - 1]!;
  const range = document.createRange();
  range.setStart(a.node, a.at);
  range.setEnd(b.node, b.at + 1);
  return range;
}

interface Highlights {
  set(name: string, h: unknown): void;
  delete(name: string): void;
}
const highlights = (): Highlights | undefined => (globalThis.CSS as unknown as { highlights?: Highlights } | undefined)?.highlights;
type HighlightCtor = new (...ranges: Range[]) => unknown;

/** Lights the words in the range and brings them into view; the page's next move takes the light away. */
export function lightRange(range: Range): void {
  const Ctor = (globalThis as unknown as { Highlight?: HighlightCtor }).Highlight;
  const h = highlights();
  if (Ctor && h) h.set(MARK_HIGHLIGHT, new Ctor(range));
  range.startContainer.parentElement?.scrollIntoView({ block: 'center', behavior: 'smooth' });
}

/** Lights the passage and brings it into view; false when the page does not hold those words. */
function mark(root: HTMLElement, passage: string): boolean {
  const range = findPassage(root, passage);
  if (range) lightRange(range);
  return range !== null;
}

/** Runs one act Sprout called, when the page offers it; says whether it did. */
export function runAct(input: unknown, decl: PageDecl, go: (href: string) => void, root: HTMLElement | null = pageRoot()): boolean {
  if (typeof input !== 'object' || input === null) return false;
  const { act, target } = input as { act?: unknown; target?: unknown };
  if (typeof target !== 'string' || !(PAGE_ACTS as readonly unknown[]).includes(act) || !decl.acts.includes(act as PageActKind)) return false;
  const want = words(target);
  switch (act as PageActKind) {
    case 'go': {
      const h = root && headings(root).find((x) => words(x.textContent) === want);
      h?.scrollIntoView({ block: 'start', behavior: 'smooth' });
      return Boolean(h);
    }
    case 'mark':
      return root ? mark(root, want) : false;
    case 'panel': {
      const p = root && panels(root).find((x) => x.getAttribute(PANEL) === want);
      if (!p) return false;
      if (p instanceof HTMLDetailsElement) p.open = true;
      else p.click();
      p.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      return true;
    }
    case 'filter': {
      const href = decl.filters?.[want];
      if (href) go(href);
      return Boolean(href);
    }
  }
}

/** The words selected on the page, apart from the dock, as they stand now. */
function selectedNow(): string {
  const s = typeof getSelection === 'function' ? getSelection() : null;
  const root = pageRoot();
  if (!s || s.isCollapsed || !root || !s.anchorNode || !root.contains(s.anchorNode)) return '';
  return words(s.toString());
}

let held = '';
const onSelection = (): void => {
  // A click in the dock collapses the page's selection; the words it held stay until another is made on the page.
  const now = selectedNow();
  if (now) held = now;
};

/** Keeps the words the person selects on the page, while the dock is open; returns the way to stop. */
export function watchSelection(): () => void {
  document.addEventListener('selectionchange', onSelection);
  return () => document.removeEventListener('selectionchange', onSelection);
}

/** The words last selected on the page, which go with the next message and only that one. */
export function takeSelection(): string {
  const now = selectedNow() || held;
  held = '';
  return now;
}

/** The page moved on: its selection and the passage Sprout marked go with it. */
export function leavePage(): void {
  held = '';
  highlights()?.delete(MARK_HIGHLIGHT);
}
