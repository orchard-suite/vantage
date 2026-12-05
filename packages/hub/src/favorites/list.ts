/** The Favorites list as the sidebar draws it: pure, so the app orders it as the hub does. */
import type { FavoriteState } from './model.ts';

/** One row of the Favorites list. */
export interface Favorite {
  readonly slug: string;
  /** The organization pins it: it shows for everyone and a person cannot remove it. */
  readonly pinned: boolean;
  /** The person may take it out of their Favorites: their own, or a pin they may hide. */
  readonly removable: boolean;
}

/**
 * The Favorites list: the person's own in their order, then each pin, lowest
 * position first, put at its position or at the end when the list is
 * shorter. A workspace both pinned and the person's own shows once, where
 * its pin puts it. Only workspaces in `open` (those the person may open)
 * count, so a pin's position is among what the person sees.
 */
export function favoriteList(state: FavoriteState, open: ReadonlySet<string>): Favorite[] {
  const { setting, own } = state;
  const hidden = new Set(setting.hideable ? own.hidden : []);
  const pins = setting.pinned.filter((x) => open.has(x.workspace) && !hidden.has(x.workspace));
  const pinned = new Set(pins.map((x) => x.workspace));
  const list: Favorite[] = [...new Set(own.mine)].filter((s) => open.has(s) && !pinned.has(s)).map((slug) => ({ slug, pinned: false, removable: true }));
  const ordered = pins.map((x, i) => ({ ...x, i })).sort((a, b) => a.at - b.at || a.i - b.i);
  for (const x of ordered) list.splice(Math.min(x.at, list.length), 0, { slug: x.workspace, pinned: true, removable: setting.hideable });
  return list;
}
