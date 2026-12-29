/**
 * The spaces a prompt may be sent into, as its picker lists them: the
 * page's own space first, then the reader's starred ones, then every other
 * A to Z. A space the reader hid, or may open but is no member of, waits
 * until they type for it. Their own space and their restricted area are
 * left out: a chat in no space is already theirs alone.
 */
import { favoriteList } from '../../../hub/src/favorites/list.ts';
import { panelGroups } from '../../../hub/src/web/shell-groups.ts';
import type { FrameWorkspace } from '../../../hub/src/web/frame-model.ts';
import type { FrameModel } from '../lib/frame.ts';

export interface SpaceRow {
  readonly slug: string;
  readonly name: string;
  /** What stands at the row's right: the space or the team it sits in. */
  readonly within?: string;
}

export interface SpaceGroup {
  readonly title: string;
  readonly rows: readonly SpaceRow[];
}

export interface PromptSpaces {
  readonly groups: readonly SpaceGroup[];
  /** Spaces that show only for typed words. */
  readonly more: readonly SpaceRow[];
  readonly count: number;
}

const byName = (a: SpaceRow, b: SpaceRow): number => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });

/** `open` is the space the page is in. */
export function promptSpaces(frame: Pick<FrameModel, 'workspaces' | 'beyond' | 'shell' | 'user'>, open: string | undefined): PromptSpaces {
  const { spaces, scopes, prefs } = frame.shell;
  const rowsOf = (list: readonly FrameWorkspace[], hand: typeof prefs['spaces.hidden']): { shown: SpaceRow[]; hidden: SpaceRow[] } => {
    const p = panelGroups(list, spaces, scopes, hand, open);
    const row = (w: FrameWorkspace, within?: string): SpaceRow => ({ slug: w.slug, name: w.name, ...(within && within !== w.name ? { within } : {}) });
    const inside = (w: FrameWorkspace): SpaceRow[] => (p.areas[w.slug] ?? []).map((a) => row(a, w.name));
    return {
      shown: p.groups.flatMap((g) => [...(g.head ? [row(g.head), ...inside(g.head)] : []), ...g.rows.flatMap((w) => [row(w, g.scope?.name), ...inside(w)])]),
      hidden: p.hidden.map((w) => row(w)),
    };
  };
  const mine = rowsOf(frame.workspaces, prefs['spaces.hidden']);
  const beyond = rowsOf(frame.beyond, { hide: [], show: frame.beyond.map((w) => w.slug) });
  const known = new Map([...mine.shown, ...mine.hidden, ...beyond.shown].map((r) => [r.slug, r]));
  const here = open === undefined ? undefined : known.get(open);
  const starred = (frame.user.favorites ? favoriteList(frame.user.favorites, new Set(known.keys())) : []).filter((f) => f.slug !== open).map((f) => known.get(f.slug)!);
  const above = new Set([...(here ? [here.slug] : []), ...starred.map((r) => r.slug)]);
  const rest = mine.shown.filter((r) => !above.has(r.slug)).sort(byName);
  const more = [...mine.hidden, ...beyond.shown].filter((r) => !above.has(r.slug)).sort(byName);
  const count = above.size + rest.length + more.length;
  if (count === 1) {
    const only = here ?? starred[0] ?? rest[0] ?? more[0]!;
    return { groups: [{ title: 'Your spaces', rows: [here ? { slug: only.slug, name: only.name, within: "This page's space" } : only] }], more: [], count };
  }
  const groups = [
    { title: "This page's space", rows: here ? [{ slug: here.slug, name: here.name }] : [] },
    { title: 'Starred', rows: starred },
    { title: 'All spaces', rows: rest },
  ].filter((g) => g.rows.length);
  return { groups, more, count };
}

/** The groups for the words typed, with the spaces that wait for them. */
export function spacesFor(all: PromptSpaces, typed: string): readonly SpaceGroup[] {
  const q = typed.trim().toLowerCase();
  if (!q) return all.groups;
  const holds = (r: SpaceRow): boolean => r.name.toLowerCase().includes(q) || r.slug.includes(q);
  const groups = all.groups.map((g) => ({ title: g.title, rows: g.rows.filter(holds) }));
  const more = all.more.filter(holds);
  const rest = groups.find((g) => g.title === 'All spaces');
  const out = groups.filter((g) => g !== rest);
  const last = [...(rest?.rows ?? []), ...more].sort(byName);
  return [...out, { title: 'All spaces', rows: last }].filter((g) => g.rows.length);
}
