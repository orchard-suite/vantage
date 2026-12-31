/**
 * What a page tells Sprout (VAN-5042 point 10): the page the person writes
 * from, the things on it now, the words they selected, and the acts Sprout
 * may take on it. Each page declares these in one place in the app; a
 * message carries them, and Sprout reads them in the line that opens the
 * message. An act moves only what the person sees, never data. A page of
 * another app Sprout's panel stands beside (VAN-5030) says its whole address.
 */

/** The acts a page may offer Sprout: go to a spot, mark a passage, open a panel, set a filter, open another page of the same app. */
export const PAGE_ACTS = ['go', 'mark', 'panel', 'filter', 'open'] as const;
export type PageActKind = (typeof PAGE_ACTS)[number];

/** The most a page may say, so one message never carries a page's whole body. */
export const PAGE_LIMITS = { things: 12, acts: 5, targets: 24, selected: 1000, words: 200, kind: 40 } as const;

/** A thing on the page: what it is, its name, and its address when it has one (`SHOP-42`, `shop/payments`). */
export interface PageThing {
  readonly kind: string;
  readonly title: string;
  readonly address?: string | undefined;
}

/** An act the page offers, what it does in words, and where it can go: headings, panels, or filters. */
export interface PageAct {
  readonly act: PageActKind;
  readonly says: string;
  readonly targets?: readonly string[] | undefined;
}

/** The page a person was on when they wrote, so Sprout knows it. */
export interface PageRef {
  readonly href: string;
  readonly title: string;
  readonly things?: readonly PageThing[] | undefined;
  /** The words the person had selected on the page when they wrote. */
  readonly selected?: string | undefined;
  readonly acts?: readonly PageAct[] | undefined;
}

type Fields = Readonly<Record<string, unknown>>;
const isObject = (v: unknown): v is Fields => typeof v === 'object' && v !== null && !Array.isArray(v);
const text = (v: unknown, max: number): boolean => typeof v === 'string' && v.length <= max;
const listOf = (v: unknown, max: number, each: (x: unknown) => boolean): boolean => v === undefined || (Array.isArray(v) && v.length <= max && v.every(each));

const isThing = (v: unknown): boolean => isObject(v) && text(v['kind'], PAGE_LIMITS.kind) && text(v['title'], PAGE_LIMITS.words) && (v['address'] === undefined || text(v['address'], PAGE_LIMITS.words));
const isAct = (v: unknown): boolean =>
  isObject(v) && (PAGE_ACTS as readonly unknown[]).includes(v['act']) && text(v['says'], PAGE_LIMITS.words) && listOf(v['targets'], PAGE_LIMITS.targets, (t) => text(t, PAGE_LIMITS.words));

/** Whether a stored event's page is one: none, or a page with what it may say. */
export function isPageRef(v: unknown): boolean {
  if (v === undefined) return true;
  if (!isObject(v) || typeof v['href'] !== 'string' || typeof v['title'] !== 'string') return false;
  return listOf(v['things'], PAGE_LIMITS.things, isThing) && (v['selected'] === undefined || text(v['selected'], PAGE_LIMITS.selected)) && listOf(v['acts'], PAGE_LIMITS.acts, isAct);
}

const thingWords = (t: PageThing): string => `${t.kind} "${t.title}"${t.address ? ` (${t.address})` : ''}`;
const actWords = (a: PageAct): string => `${a.act}: ${a.says}${a.targets?.length ? ` [${a.targets.map((t) => JSON.stringify(t)).join(', ')}]` : ''}`;

/** The app a page is of, by its host, when that is another app's and one the hub names; none for the hub's own pages. */
export function memberOf(page: Pick<PageRef, 'href'> | undefined, members: readonly string[]): string | undefined {
  if (!page || !URL.canParse(page.href)) return undefined;
  const at = new URL(page.href);
  return members.includes(at.origin) ? at.host : undefined;
}

/** How the agent takes an act on the page: with Sprout's own tool, or by the hub's door, on a machine that holds only the hub's tools. */
export type ActsBy = 'own' | 'door';
const TAKEN: Readonly<Record<ActsBy, string>> = {
  own: 'show_on_page acts here',
  door: 'Acts on this page, each taken with vantage_tool {"tool":"vantage_show_on_page","arguments":{"act":"...","target":"..."}}, which moves only what your person sees, so a form it fills in is theirs to send',
};

/** The page as Sprout reads it, at the head of a message. */
export function pageLine(page: PageRef, by: ActsBy = 'own'): string {
  const lines = [`[On the page "${page.title}" (${page.href})]`];
  if (page.things?.length) lines.push(`[On it: ${page.things.map(thingWords).join('; ')}]`);
  if (page.selected) lines.push(`[Selected: ${JSON.stringify(page.selected)}]`);
  if (page.acts?.length) lines.push(`[${TAKEN[by]}: ${page.acts.map(actWords).join('; ')}]`);
  return lines.join('\n');
}
